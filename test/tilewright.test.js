import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { validate } from '../shared/schema.js';
import { ConfigStore } from '../server/config.js';
import { request } from '../server/request.js';
import { selfSigned } from '../server/cert.js';
import { pluck } from '../server/widgets.js';
import { createApp } from '../server/app.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tw-'));
const listen = h => new Promise(r => { const s = http.createServer(h).listen(0, '127.0.0.1', () => { s.unref(); r(`http://127.0.0.1:${s.address().port}`); }); });
const tile = (o = {}) => ({ id: 'a', type: 'app', x: 0, y: 0, w: 2, h: 2, ...o });
const cfg = (...tiles) => ({ version: 1, title: 'T', boards: [{ id: 'home', name: 'Home', tiles }] });
const PW = 'correct horse battery';

async function boot(opts = {}) {
  const dir = tmp();
  const made = createApp({ dataDir: dir, ...opts });
  const base = await listen(made.app);
  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const r = await fetch(base + url, { method, redirect: 'manual', headers: { 'x-tilewright': '1', cookie, ...(body && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body });
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, headers: r.headers, text, json };
  };
  const signIn = async () => { const r = await call('POST', '/api/password', { code: made.auth.newCode(60_000), password: PW }); assert.equal(r.status, 200, r.text); cookie = r.headers.get('set-cookie').split(';')[0]; return r; };
  const save = async c => { const { rev } = (await call('GET', '/api/config')).json; return call('PUT', '/api/config', { config: c, rev }); };
  return { dir, base, call, signIn, save, setCookie: c => { cookie = c; }, ...made };
}

test('schema accepts a good config and names each problem', () => {
  assert.deepEqual(validate(cfg(tile({ style: { radius: 4 }, options: { url: 'http://x.lan' } }))), []);
  const bad = t => validate(cfg(t)).join();
  assert.match(bad(tile({ options: { url: 'javascript:alert(1)' } })), /options\.url must be a full http/);
  assert.match(bad(tile({ options: { url: 'http://u:p@x' } })), /without a username/);
  assert.match(bad(tile({ style: { colour: 1 } })), /style\.colour is not a known setting/);
  assert.match(bad(tile({ style: { constructor: 1 } })), /not a known setting/);
  assert.match(bad(tile({ type: 'toString' })), /type must be one of/);
  assert.match(bad(tile({ x: 11 })), /wider than/);
  assert.match(bad(tile({ type: 'media', options: { token: 'k' } })), /must not be in this file/);
  assert.match(validate(cfg(tile(), tile())).join(), /used twice/);
  for (const v of [null, [], 'x', { version: 1, title: 'x', boards: [null] }, cfg(null), cfg({ ...tile(), options: { url: 1 } })]) assert.ok(validate(v).length);
});

test('browser saves keep comments, and stale or broken files are not overwritten', () => {
  const dir = tmp(), s = new ConfigStore(dir);
  fs.writeFileSync(s.file, '# top\nversion: 1\ntitle: T # my title\nboards:\n  - id: home\n    name: Home\n    tiles:\n      # the plex tile\n      - {id: a, type: app, x: 0, y: 0, w: 2, h: 2}\n      - {id: b, type: clock, x: 2, y: 0, w: 2, h: 2} # b\n');
  const { config, rev } = s.read();
  const next = structuredClone(config);
  next.title = 'New'; next.boards[0].tiles.reverse(); next.boards[0].tiles[1].style = { radius: 3 };
  s.save(next, rev);
  const text = fs.readFileSync(s.file, 'utf8');
  for (const c of ['# top', '# my title', '# b']) assert.ok(text.includes(c), c);
  assert.deepEqual(s.read().config, next);
  assert.throws(() => s.save(next, rev), { status: 409 });
  fs.writeFileSync(s.file, 'title: [');
  const broken = s.read();
  assert.ok(broken.error); assert.deepEqual(broken.config, next);
  assert.throws(() => s.save(next, broken.rev), { status: 409 });
  assert.equal(fs.readFileSync(s.file, 'utf8'), 'title: [');
  assert.ok(fs.readdirSync(s.backups).length);
});

test('YAML anchors survive as correct values', () => {
  const s = new ConfigStore(tmp());
  fs.writeFileSync(s.file, 'version: 1\ntitle: T\nboards:\n  - id: h\n    name: H\n    tiles:\n      - {id: a, type: clock, x: 0, y: 0, w: 2, h: 2, style: &s {radius: 3}}\n      - {id: b, type: clock, x: 2, y: 0, w: 2, h: 2, style: *s}\n');
  const { config, rev } = s.read(); const next = structuredClone(config);
  next.boards[0].tiles[0].style = { radius: 9 }; next.boards[0].tiles[1].style = { radius: 3 };
  assert.deepEqual(s.save(next, rev).config, next);
});

test('nothing is reachable without signing in', async () => {
  const t = await boot();
  for (const p of ['/api/config', '/api/config/text', '/api/data/clock', '/api/discover', '/api/icons', '/uploads/x', '/icons/plex']) assert.equal((await t.call('GET', p)).status, 401, p);
  assert.equal((await t.call('GET', '/')).headers.get('location'), '/login');
  assert.equal((await t.call('PUT', '/api/config', {})).status, 401);
  for (const p of ['/assets/../server/app.js', '/assets/%2e%2e/package.json', '/data/auth.json', '/.env', '/package.json', '/shared/..%2fdata%2fauth.json']) assert.notEqual((await t.call('GET', p)).status, 200, p);
});

test('passwords: codes are single use and expire, cookies are locked down, hash is salted', async () => {
  const t = await boot();
  assert.equal((await t.call('POST', '/api/password', { code: 'WRONG', password: PW })).status, 403);
  const old = t.auth.newCode(-1);
  assert.equal((await t.call('POST', '/api/password', { code: old, password: PW })).status, 403);
  assert.equal((await t.call('POST', '/api/password', { code: t.auth.newCode(1000), password: 'short' })).status, 400);
  const code = t.auth.newCode(60_000);
  const r = await t.call('POST', '/api/password', { code, password: PW });
  assert.match(r.headers.get('set-cookie'), /^__Host-tilewright=.*Path=\/.*HttpOnly.*Secure.*SameSite=Strict/);
  assert.equal((await t.call('POST', '/api/password', { code, password: PW })).status, 403);
  const saved = fs.readFileSync(path.join(t.dir, 'auth.json'), 'utf8');
  assert.ok(!saved.includes(PW) && !saved.includes(r.headers.get('set-cookie').split(/[=;]/)[1]));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(t.dir, 'auth.json')).mode & 0o777, 0o600);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  t.setCookie(cookie);
  assert.equal((await t.call('GET', '/api/config')).status, 200);
  await t.signIn(); // a reset signs out other devices
  t.setCookie(cookie);
  assert.equal((await t.call('GET', '/api/config')).status, 401);
});

test('login is rate limited and logged', async () => {
  const t = await boot({ loginLimit: 3 }); await t.signIn();
  for (let i = 0; i < 3; i++) assert.equal((await t.call('POST', '/api/login', { password: 'nope' })).status, 401);
  assert.equal((await t.call('POST', '/api/login', { password: PW })).status, 429);
  const log = fs.readFileSync(path.join(t.dir, 'security.log'), 'utf8');
  assert.match(log, /login-failed/); assert.match(log, /rate-limited/); assert.ok(!log.includes('nope'));
});

test('cross-site writes are blocked and security headers are set', async () => {
  const t = await boot(); await t.signIn();
  for (const h of [{ 'x-tilewright': '' }, { origin: 'https://evil.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await t.call('POST', '/api/logout', {}, h)).status, 403);
  const h = (await t.call('GET', '/')).headers;
  assert.match(h.get('content-security-policy'), /script-src 'self'/); assert.ok(!/unsafe/.test(h.get('content-security-policy')));
  assert.equal(h.get('x-content-type-options'), 'nosniff'); assert.equal(h.get('access-control-allow-origin'), null); assert.equal(h.get('x-powered-by'), null);
});

test('behind a proxy, plain HTTP is redirected and only the named proxy is believed', async () => {
  const t = await boot({ proxy: '127.0.0.1' });
  const r = await t.call('GET', '/login'); assert.equal(r.status, 308); assert.match(r.headers.get('location'), /^https:/);
  assert.equal((await t.call('GET', '/login', null, { 'x-forwarded-proto': 'https' })).status, 200);
  const u = await boot({ proxy: '10.9.9.9' });
  assert.equal((await u.call('GET', '/login', null, { 'x-forwarded-proto': 'https' })).status, 308);
});

test('keys stay on the server and are not sent to a changed address', async () => {
  let seen = []; const plex = await listen((q, s) => { seen.push(q.headers['x-plex-token']); s.end(JSON.stringify({ MediaContainer: q.url.startsWith('/library/sections/') ? { totalSize: 42 } : q.url === '/library/sections' ? { Directory: [{ key: '1', title: 'Movies' }] }
    : { Metadata: [{ title: 'Ep', grandparentTitle: 'Show', viewOffset: 50, duration: 100, User: { title: 'Xav' }, Player: { state: 'playing' } }] } })); });
  const stolen = []; const other = await listen((q, s) => { stolen.push(q.headers['x-plex-token']); s.end('{}'); });
  const t = await boot(); await t.signIn();
  assert.equal((await t.save(cfg(tile({ type: 'media', options: { url: plex } })))).status, 200);
  assert.equal((await t.call('PUT', '/api/secret/a', { value: 'SECRETKEY' })).status, 200);
  assert.deepEqual((await t.call('GET', '/api/data/a')).json, { playing: [{ title: 'Show: Ep', user: 'Xav', paused: false, progress: 50 }], counts: [{ name: 'Movies', count: 42 }] });
  assert.ok(seen.every(k => k === 'SECRETKEY'));
  for (const p of ['/api/config', '/api/config/text']) assert.ok(!(await t.call('GET', p)).text.includes('SECRETKEY'));
  await t.save(cfg(tile({ type: 'media', options: { url: other } })));
  assert.match((await t.call('GET', '/api/data/a')).json.error, /enter the key again/);
  assert.equal(stolen.length, 0);
});

test('jellyfin, docker, proxmox, custom API and status tiles', async () => {
  const jelly = await listen((q, s) => { assert.equal(q.headers.authorization, 'MediaBrowser Token="K"'); s.end(JSON.stringify(q.url === '/Sessions' ? [{ UserName: 'X' }, { UserName: 'Y', NowPlayingItem: { Name: 'Film', RunTimeTicks: 10 }, PlayState: { PositionTicks: 5, IsPaused: true } }] : { MovieCount: 3, SeriesCount: 0 })); });
  const dock = await listen((q, s) => s.end(JSON.stringify([{ Id: 'abc', Names: ['/plex'], Image: 'lscr.io/linuxserver/plex:latest', State: 'running', Status: 'Up 2 days (unhealthy)', Ports: [{ PublicPort: 32400, Type: 'tcp' }], Labels: {} },
    { Id: 'def', Names: ['/old'], Image: 'x', State: 'exited', Status: 'Exited (1)', Labels: { 'homepage.href': 'javascript:alert(1)' } }])));
  const pve = await listen((q, s) => { assert.equal(q.headers.authorization, 'PVEAPIToken=u@pam!t=1'); assert.equal(q.url, '/api2/json/nodes/pve/status'); s.end(JSON.stringify({ data: { cpu: 0.5, memory: { used: 1, total: 4 }, rootfs: { used: 1, total: 2 }, uptime: 9 } })); });
  const api = await listen((q, s) => { if (q.url === '/r') { s.writeHead(302, { location: 'http://127.0.0.1:1' }); return s.end(); } if (q.url === '/500') s.statusCode = 500; s.end(JSON.stringify({ items: [{ n: 0 }], ok: false })); });
  const t = await boot({ dockerApi: dock }); await t.signIn();
  const r = await t.save(cfg(tile({ id: 'j', type: 'media', options: { server: 'jellyfin', url: jelly } }), tile({ id: 'd', type: 'docker' }), tile({ id: 'p', type: 'system', options: { source: 'proxmox', url: pve } }),
    tile({ id: 'c', type: 'api', options: { url: api, fields: [{ label: 'N', path: 'items[0].n' }, { path: 'nope.x' }, { path: 'ok' }] } }), tile({ id: 'r', type: 'api', options: { url: `${api}/r` } }),
    tile({ id: 'up', options: { url: api } }), tile({ id: 'e5', options: { url: `${api}/500` } }), tile({ id: 'down', options: { url: 'http://127.0.0.1:1' } }), tile({ id: 's', type: 'system' })));
  assert.equal(r.status, 200, r.text);
  await t.call('PUT', '/api/secret/j', { value: 'K' }); await t.call('PUT', '/api/secret/p', { value: 'u@pam!t=1' });
  const get = async id => (await t.call('GET', `/api/data/${id}`)).json;
  assert.deepEqual(await get('j'), { playing: [{ title: 'Film', user: 'Y', paused: true, progress: 50 }], counts: [{ name: 'Movies', count: 3 }] });
  const d = await get('d'); assert.equal(d.running, 1); assert.equal(d.stopped, 1); assert.equal(d.list.find(c => c.name === 'plex').sick, true);
  const p = await get('p'); assert.equal(p.cpu, 50); assert.equal(p.mem.pct, 25); assert.equal(p.disk.pct, 50);
  assert.deepEqual((await get('c')).values.map(v => v.value), ['0', null, 'false']);
  assert.match((await get('r')).error, /302/);
  assert.equal((await get('up')).up, true); assert.equal((await get('e5')).up, false); assert.equal((await get('down')).note, 'Nothing is answering at that address');
  const s = await get('s'); assert.ok(s.mem.total > 0 && s.disk.total > 0);
  const found = (await t.call('GET', '/api/discover')).json; assert.equal(found.length, 1); assert.equal(found[0].url, 'http://127.0.0.1:32400');
});

test('metadata addresses are refused in every spelling', async () => {
  for (const u of ['http://169.254.169.254/', 'http://2852039166/', 'http://0xa9fea9fe/', 'http://[::ffff:169.254.169.254]/', 'http://[fe80::1]/']) await assert.rejects(request(u), { status: 400 }, u);
  await assert.rejects(request('file:///etc/passwd'));
});

test('slow and oversized answers are cut off', async () => {
  const slow = await listen(() => {}); await assert.rejects(request(slow, { timeout: 100 }), /too long/);
  const big = await listen((q, s) => s.end(Buffer.alloc(5000))); await assert.rejects(request(big, { max: 1000 }), /too large/);
});

test('uploads are checked by content and size', async () => {
  const t = await boot(); await t.signIn();
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(20)]);
  const ok = await t.call('POST', '/api/upload', png, { 'content-type': 'image/png' });
  assert.match(ok.json.value, /^upload:[a-f0-9]{24}\.png$/);
  assert.equal((await t.call('GET', `/uploads/${ok.json.value.slice(7)}`)).status, 200);
  assert.equal((await t.call('POST', '/api/upload', Buffer.from('<svg onload=alert(1)>'), { 'content-type': 'image/png' })).status, 400);
  assert.equal((await t.call('POST', '/api/upload', png, { 'content-type': 'text/html' })).status, 400);
  assert.equal((await t.call('POST', '/api/upload', Buffer.alloc(9_000_000), { 'content-type': 'image/png' })).status, 413);
});

test('pluck walks own properties only', () => {
  assert.equal(pluck({ a: [{ b: 1 }] }, 'a[0].b'), 1);
  assert.equal(pluck({}, 'constructor.name'), undefined);
});

test('the built-in certificate is valid for its names and addresses', async () => {
  const { key, cert } = selfSigned(['box.lan', '192.168.1.20', '127.0.0.1', 'fd00::1:2']);
  const c = new X509Certificate(cert);
  assert.ok(c.verify(c.publicKey)); assert.equal(c.ca, false);
  assert.ok(c.checkHost('box.lan') && c.checkIP('192.168.1.20') && c.checkIP('fd00::1:2')); assert.equal(c.checkHost('other.lan'), undefined);
  const s = https.createServer({ key, cert }, (q, r) => r.end('hi')).listen(0, '127.0.0.1'); await new Promise(r => s.on('listening', r));
  const status = await new Promise((ok, no) => https.get({ host: '127.0.0.1', port: s.address().port, ca: cert, agent: false }, r => { r.resume(); ok(r.statusCode); }).on('error', no)); // trusted, so fully verified
  assert.equal(status, 200); s.close();
});

test('the starter board only shows Docker when it is connected', () => {
  const types = d => new ConfigStore(tmp(), d).read().config.boards[0].tiles.map(t => t.type);
  assert.ok(types(true).includes('docker')); assert.ok(!types(false).includes('docker'));
});
