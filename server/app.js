import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ConfigStore, fail } from './config.js';
import { Auth, Secrets, SESSION_MS } from './auth.js';
import { Icons } from './icons.js';
import { FILES, serve } from './assets.js';
import { tileData, discover, forget } from './widgets.js';
import { optionsOf, isHttpUrl, WIDGETS } from '../shared/schema.js';

const COOKIE = '__Host-tilewright';

export function createApp({ dataDir, dockerApi = '', proxy = '', hsts = false, loginLimit = 10, services = {} }) {
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
  const store = new ConfigStore(dataDir, !!dockerApi), auth = new Auth(dataDir), secrets = new Secrets(dataDir), icons = new Icons(dataDir);
  const ctx = { secrets, dockerApi, services };
  const logFile = path.join(dataDir, 'security.log');
  const log = (event, req, extra = {}) => {
    const line = JSON.stringify({ time: new Date().toISOString(), event, ip: req?.ip, path: req?.path, ...extra });
    console.warn(line);
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1_000_000) fs.renameSync(logFile, `${logFile}.1`);
      fs.appendFileSync(logFile, `${line}\n`, { mode: 0o600 });
    } catch (e) { console.error('security.log could not be written:', e.code); }
  };
  const start = store.read();
  if (start.config && !start.error) secrets.prune(new Set(start.config.boards.flatMap(b => b.tiles.map(t => t.id))));

  const app = express();
  app.disable('x-powered-by');
  if (proxy) app.set('trust proxy', proxy.split(',').map(s => s.trim()));
  app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'"],
      connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"], upgradeInsecureRequests: null } },
    strictTransportSecurity: hsts, // off by default: it would force HTTPS on every other port of the same host name
    referrerPolicy: { policy: 'no-referrer' },
  }));
  app.get('/health', (req, res) => res.json({ ok: true }));
  if (proxy) app.use((req, res, next) => {
    if (req.secure) return next();
    if (req.method !== 'GET' || !/^[\w.-]+(:\d+)?$/.test(req.headers.host ?? '')) return next(fail(403, 'Use HTTPS'));
    res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
  });

  const limited = name => (req, res, next, o) => { log('rate-limited', req, { limit: name }); res.status(o.statusCode).json({ error: 'Too many tries. Wait a few minutes' }); };
  app.use(rateLimit({ windowMs: 60_000, limit: 1500, standardHeaders: 'draft-8', legacyHeaders: false, handler: limited('all') }));
  const loginGate = rateLimit({ windowMs: 15 * 60_000, limit: loginLimit, skipSuccessfulRequests: true, standardHeaders: 'draft-8', legacyHeaders: false, handler: limited('login') });

  const cookie = req => (req.headers.cookie ?? '').split(/;\s*/).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const cookieOpts = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };

  // Cross-site requests cannot add this header, and their Origin will not match.
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    let ok = req.headers['x-tilewright'] === '1' && !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']);
    if (ok && req.headers.origin) { try { ok = new URL(req.headers.origin).host === req.headers.host; } catch { ok = false; } }
    if (ok) return next();
    log('blocked-cross-site', req, { origin: String(req.headers.origin ?? '').slice(0, 200) });
    next(fail(403, 'Request blocked'));
  });

  for (const url of Object.keys(FILES)) if (url !== '/') app.get(url, serve(url));

  const json = express.json({ limit: '1mb' });
  app.get('/api/status', (req, res) => res.json({ ready: auth.ready }));
  app.post('/api/login', loginGate, json, async (req, res) => {
    const token = await auth.login(req.body?.password);
    if (!token) { log('login-failed', req); throw fail(401, 'Wrong password'); }
    log('login', req);
    res.cookie(COOKIE, token, { ...cookieOpts, maxAge: SESSION_MS }).json({ ok: true });
  });
  app.post('/api/password', loginGate, json, async (req, res) => {
    try { await auth.setPassword(req.body?.code ?? '', req.body?.password); }
    catch (e) { if (e.status === 403) log('bad-code', req); throw e; }
    log('password-set', req);
    const token = await auth.login(req.body.password);
    res.cookie(COOKIE, token, { ...cookieOpts, maxAge: SESSION_MS }).json({ ok: true });
  });

  // Everything below needs a signed-in owner.
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (auth.session(cookie(req))) return next();
    if (req.path === '/') return res.redirect('/login');
    next(fail(401, 'Sign in first'));
  });
  app.get('/', serve('/'));
  app.post('/api/logout', (req, res) => { auth.logout(cookie(req)); res.clearCookie(COOKIE, cookieOpts).json({ ok: true }); });

  const view = s => ({ config: s.config, rev: s.rev, error: s.error, docker: !!dockerApi, keys: Object.keys(secrets.load()) }); // names only, never values
  app.get('/api/config', (req, res) => res.json(view(store.read())));
  app.get('/api/rev', (req, res) => res.json({ rev: store.read().rev }));
  app.put('/api/config', json, (req, res) => res.json(view(store.save(req.body?.config, req.body?.rev))));
  app.get('/api/config/text', (req, res) => { const { text, rev } = store.read(); res.json({ text, rev }); });
  app.put('/api/config/text', json, (req, res) => {
    if (typeof req.body?.text !== 'string') throw fail(400, 'Text is missing');
    res.json(view(store.saveText(req.body.text, req.body.rev)));
  });

  const tile = id => store.tile(id) ?? (() => { throw fail(404, 'That tile is not saved yet'); })();
  app.get('/api/data/:id', async (req, res) => res.json(await tileData(tile(req.params.id), ctx)));
  app.put('/api/secret/:id/:calendar', json, (req, res) => {
    const t = tile(req.params.id), c = req.params.calendar, v = req.body?.value;
    if (t.type !== 'calendar' || !optionsOf(t).calendars.some(x => x.id === c)) throw fail(404, 'That calendar is not saved yet');
    const link = typeof v === 'string' ? v.trim().replace(/^webcals?:/i, 'https:') : null;
    if (link === null || link.length > 2000 || (link && !isHttpUrl(link))) throw fail(400, 'Paste the whole link, starting with https:// or webcal://');
    secrets.set(`${t.id}.${c}`, link, link);
    log(link ? 'key-saved' : 'key-removed', req);
    res.json({ keys: Object.keys(secrets.load()) });
  });
  app.put('/api/secret/:id', json, (req, res) => {
    const t = tile(req.params.id), v = req.body?.value, url = WIDGETS[t.type].host ?? optionsOf(t).url;
    if (typeof v !== 'string' || v.length > 2000 || /[\r\n\0]/.test(v)) throw fail(400, 'That key is not valid');
    if (v && !url) throw fail(400, 'Add the address before the key');
    secrets.set(t.id, v.trim(), url);
    forget(t.id);
    log(v ? 'key-saved' : 'key-removed', req);
    res.json({ keys: Object.keys(secrets.load()) });
  });
  app.get('/api/discover', async (req, res) => res.json(await discover(ctx, await icons.list(), req.hostname)));

  app.get('/api/icons', async (req, res) => {
    const q = String(req.query.q ?? '').toLowerCase().trim().replace(/\s+/g, '-');
    const names = [...(await icons.list()).keys()].filter(n => n.includes(q));
    res.json(names.sort((a, b) => b.startsWith(q) - a.startsWith(q) || a.length - b.length || a.localeCompare(b)).slice(0, 40));
  });
  const safeImage = { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Cache-Control': 'private, max-age=86400' };
  app.get('/icons/:name', async (req, res) => {
    const f = await icons.file(req.params.name);
    if (!f) throw fail(404, 'No such icon');
    res.set(safeImage).sendFile(path.resolve(f), { cacheControl: false, dotfiles: 'allow' });
  });

  const uploads = path.join(dataDir, 'uploads');
  const kind = b => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png'
    : b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'jpg'
    : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
  app.post('/api/upload', express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '8mb' }), (req, res) => {
    const ext = Buffer.isBuffer(req.body) && kind(req.body);
    if (!ext) { log('upload-refused', req); throw fail(400, 'Use a PNG, JPG or WebP image'); }
    const name = `${createHash('sha256').update(req.body).digest('hex').slice(0, 24)}.${ext}`;
    if (!fs.existsSync(path.join(uploads, name)) && fs.readdirSync(uploads).length >= 200) throw fail(400, 'There are already 200 images. Delete some from data/uploads');
    fs.writeFileSync(path.join(uploads, name), req.body);
    res.json({ value: `upload:${name}` });
  });
  app.get('/uploads/:name', (req, res) => {
    if (!/^[a-f0-9]{24}\.(png|jpg|webp)$/.test(req.params.name)) throw fail(404, 'Not found');
    res.set(safeImage).sendFile(path.resolve(uploads, req.params.name), { cacheControl: false, dotfiles: 'allow' });
  });

  app.use((req, res, next) => next(fail(404, 'Not found')));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error(err);
    const message = err.expose ? (err.type === 'entity.too.large' ? 'That is too large' : err.type === 'entity.parse.failed' ? 'That was not valid JSON' : err.message) : 'Something went wrong. Check the server log';
    res.status(status).json({ error: message });
  });
  return { app, auth, store };
}
