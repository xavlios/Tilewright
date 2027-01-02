import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { validate, SERVICES } from '../shared/schema.js';
import { ConfigStore } from '../server/config.js';
import { request } from '../server/request.js';
import { selfSigned } from '../server/cert.js';
import { parseCalendar } from '../server/calendar.js';
import { service } from '../server/services.js';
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

const ics = (...ev) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Work', ...ev.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const range = (a, b) => [Date.parse(a), Date.parse(b)];

test('calendars: repeats, edits, cancellations, time zones and all-day events', () => {
  const text = ics(
    ['UID:r', 'SUMMARY:Standup', 'DTSTART;TZID=America/New_York:20261026T090000', 'DTEND;TZID=America/New_York:20261026T091500', 'RRULE:FREQ=WEEKLY', 'EXDATE;TZID=America/New_York:20261109T090000'],
    ['UID:r', 'SUMMARY:Standup moved', 'RECURRENCE-ID;TZID=America/New_York:20261116T090000', 'DTSTART;TZID=America/New_York:20261117T100000', 'DTEND;TZID=America/New_York:20261117T101500'],
    ['UID:a', 'SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261110', 'DTEND;VALUE=DATE:20261113'],
    ['UID:c', 'SUMMARY:Gone', 'STATUS:CANCELLED', 'DTSTART:20261110T100000Z'], ['UID:u', 'DTSTART:20261111T100000Z', 'DTEND:20261111T110000Z'], ['UID:old', 'SUMMARY:Old', 'DTSTART:20200101T100000Z']);
  const { name, events } = parseCalendar(text, ...range('2026-10-25', '2026-11-20'));
  assert.equal(name, 'Work');
  assert.deepEqual(events.filter(e => /Standup/.test(e.title)).map(e => [e.title, e.start]).sort((a, b) => (a[1] < b[1] ? -1 : 1)), [['Standup', '2026-10-26T13:00:00.000Z'], ['Standup', '2026-11-02T14:00:00.000Z'], ['Standup moved', '2026-11-17T15:00:00.000Z']]); // clocks change on Nov 1
  const trip = events.find(e => e.title === 'Trip'); assert.deepEqual([trip.allDay, trip.start, trip.end], [true, '2026-11-10', '2026-11-12']);
  assert.ok(events.some(e => e.title === 'Busy')); assert.ok(!events.some(e => /Gone|Old/.test(e.title)));
});

test('calendars: a zone defined in the file is used, and endless repeats are cut off', () => {
  const zone = ['BEGIN:VTIMEZONE', 'TZID:Custom', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0300', 'END:STANDARD', 'END:VTIMEZONE'].join('\r\n');
  const text = ics(['UID:z', 'SUMMARY:Z', 'DTSTART;TZID=Custom:20261110T120000']).replace('BEGIN:VEVENT', `${zone}\r\nBEGIN:VEVENT`);
  assert.equal(parseCalendar(text, ...range('2026-11-01', '2026-12-01')).events[0].start, '2026-11-10T09:00:00.000Z');
  const t0 = Date.now(); parseCalendar(ics(['UID:s', 'DTSTART:19700101T000000Z', 'RRULE:FREQ=SECONDLY']), ...range('2026-11-01', '2026-12-01'), 200); assert.ok(Date.now() - t0 < 1500);
  assert.throws(() => parseCalendar('<html></html>', 0, 1));
});

test('weather, stocks and calendar tiles', async () => {
  const seen = [], json = (s, v, code = 200) => { s.statusCode = code; s.end(JSON.stringify(v)); };
  const base = await listen((q, s) => {
    const u = new URL(q.url, 'http://x'); seen.push([u.pathname, u.search, q.headers['x-finnhub-token']]);
    if (u.pathname === '/v1/search') return json(s, u.searchParams.get('name') === 'Nowhere' ? {} : { results: [{ name: 'Boston', admin1: 'Massachusetts', latitude: 42.4, longitude: -71.1 }] });
    if (u.pathname === '/v1/forecast') return json(s, { current: { temperature_2m: 40.6, apparent_temperature: 35.2, weather_code: 3, is_day: 1, wind_speed_10m: 9.7 }, daily: { time: ['2026-12-26', '2026-12-27'], weather_code: [3, 71], temperature_2m_max: [41, 30], temperature_2m_min: [30, 20], precipitation_probability_max: [10, null] } });
    if (u.pathname === '/api/v1/quote') return { AAPL: () => json(s, { c: 200, d: -2, dp: -0.99 }), ZZZZ: () => json(s, { c: 0, d: null, dp: null }), 'SAP.DE': () => json(s, {}, 403) }[u.searchParams.get('symbol')]();
    if (u.pathname === '/redirect') { s.writeHead(302, { location: '/private-abc.ics' }); return s.end(); }
    if (u.pathname === '/private-abc.ics') return s.end(ics(['UID:1', 'SUMMARY:<b>Now</b>', `DTSTART:${new Date(Date.now() + 3600_000).toISOString().replace(/[-:]|\.\d+/g, '')}`]));
    json(s, {}, 500);
  });
  const t = await boot({ services: { finnhub: base, weather: base, geocoding: base } }); await t.signIn();
  assert.equal((await t.save(cfg(tile({ id: 'w', type: 'weather', options: { place: 'Boston' } }), tile({ id: 'w2', type: 'weather', options: { place: 'Nowhere' } }), tile({ id: 's', type: 'stocks', options: { symbols: 'aapl, ZZZZ SAP.DE' } }),
    tile({ id: 'c', type: 'calendar', options: { calendars: [{ id: 'one', name: 'Mine' }, { id: 'two', name: 'Other' }] } })))).status, 200);
  const get = async id => (await t.call('GET', `/api/data/${id}`)).json, key = (p, value) => t.call('PUT', `/api/secret/${p}`, { value });

  const w = await get('w'); assert.equal(w.place, 'Boston, Massachusetts'); assert.deepEqual(w.now, { temp: 41, feels: 35, code: 3, day: true }); assert.equal(w.days[1].code, 71); assert.match(seen.find(r => r[0] === '/v1/forecast')[1], /fahrenheit/);
  await get('w'); assert.equal(seen.filter(r => r[0] === '/v1/forecast').length, 1); // shared between screens
  assert.match((await get('w2')).error, /not found/);

  assert.match((await get('s')).error, /key/); assert.equal((await key('s', 'FINN')).status, 200);
  assert.deepEqual((await get('s')).quotes, [{ symbol: 'AAPL', price: 200, change: -2, percent: -0.99 }, { symbol: 'ZZZZ', note: 'Not found' }, { symbol: 'SAP.DE', note: 'Not in your plan' }]);
  assert.ok(seen.filter(r => r[0] === '/api/v1/quote').every(r => r[2] === 'FINN' && !r[1].includes('FINN')));

  assert.equal((await key('c/nope', `${base}/x`)).status, 404); assert.equal((await key('c/one', 'javascript:alert(1)')).status, 400);
  assert.deepEqual((await key('c/one', `${base}/redirect`)).json.keys.sort(), ['c.one', 's']);
  const c = await get('c'); assert.equal(c.events[0].title, '<b>Now</b>'); assert.equal(c.events[0].calendar, 'Mine'); assert.deepEqual(c.problems, ['Other needs its link']);
  for (const p of ['/api/config', '/api/config/text', '/api/data/c']) assert.ok(!(await t.call('GET', p)).text.includes('/redirect'), p);
  const kept = createApp({ dataDir: t.dir }); assert.ok(kept); assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(t.dir, 'secrets.json')))).sort(), ['c.one', 's']); // restart keeps them
});

test('every connected app is read correctly and sends its key the right way', async () => {
  const inDays = n => new Date(Date.now() + n * 86400_000).toISOString(), basicOk = q => q.headers.authorization === `Basic ${Buffer.from('me:pa:ss').toString('base64')}`, bearer = q => q.headers.authorization === 'Bearer KEY', x = q => q.headers['x-api-key'] === 'KEY';
  const arr = (v, soon) => ({ [`/api/${v}/queue`]: { totalRecords: 1, records: [{ title: 'Q', size: 100, sizeleft: 25, trackedDownloadStatus: 'warning' }] }, [`/api/${v}/wanted/missing`]: { totalRecords: 7 }, [`/api/${v}/calendar`]: [soon] });
  // app: [key, is the request signed correctly, answers by path, first stat, first row, extra options]
  const cases = {
    sonarr: ['KEY', x, arr('v3', { series: { title: 'S' }, seasonNumber: 2, episodeNumber: 3, airDateUtc: inDays(1) }), ['In queue', 1], { text: 'Q', progress: 75, state: 'warn' }],
    radarr: ['KEY', x, arr('v3', { title: 'M', inCinemas: inDays(-90), digitalRelease: inDays(2) }), ['In queue', 1], { text: 'Q', progress: 75, state: 'warn' }],
    lidarr: ['KEY', x, arr('v1', { title: 'A', artist: { artistName: 'B' }, releaseDate: inDays(1) }), ['In queue', 1], { text: 'Q', progress: 75, state: 'warn' }],
    prowlarr: ['KEY', x, { '/api/v1/indexer': [{ enable: true }, { enable: false }], '/api/v1/indexerstats': { indexers: [{ numberOfQueries: 5 }] } }, ['Indexers', 1]],
    bazarr: ['KEY', x, { '/api/movies/wanted': { total: 3 }, '/api/episodes/wanted': { total: 4 } }, ['Movies missing subtitles', 3]],
    qbittorrent: ['me:pa:ss', q => q.url === '/api/v2/auth/login' || q.headers.cookie === 'SID=abc', { '/api/v2/auth/login': (q, s, body) => { assert.equal(body, 'username=me&password=pa%3Ass'); s.setHeader('set-cookie', 'SID=abc; HttpOnly'); return 'Ok.'; }, '/api/v2/transfer/info': { dl_info_speed: 9, up_info_speed: 1 }, '/api/v2/torrents/info': [{ name: 'T', progress: 0.5 }] }, ['Downloading', 1], { text: 'T', progress: 50 }],
    transmission: ['me:pa:ss', basicOk, { '/transmission/rpc': (q, s) => { if (q.headers['x-transmission-session-id'] !== 'tok') { s.statusCode = 409; s.setHeader('x-transmission-session-id', 'tok'); return ''; } return { arguments: { torrents: [{ name: 'T', percentDone: 0.25, status: 4, rateDownload: 5, rateUpload: 0 }, { name: 'U', percentDone: 1, status: 6, rateDownload: 0, rateUpload: 2 }] } }; } }, ['Downloading', 1], { text: 'T', progress: 25 }],
    sabnzbd: ['KEY', q => q.url.includes('apikey=KEY'), { '/api': { queue: { noofslots: 1, kbpersec: '10.0', timeleft: '0:01:00', slots: [{ filename: 'F', percentage: '40' }] } } }, ['In queue', 1], { text: 'F', progress: 40 }],
    nzbget: ['me:pa:ss', basicOk, { '/jsonrpc/status': { result: { DownloadRate: 1, RemainingSizeMB: 2 } }, '/jsonrpc/listgroups': { result: [{ NZBName: 'N', FileSizeMB: 10, RemainingSizeMB: 5 }] } }, ['In queue', 1], { text: 'N', progress: 50 }],
    pihole: ['KEY', q => q.url === '/api/auth' || q.headers['x-ftl-sid'] === 'sid', { '/api/auth': (q, s, body) => ({ session: { valid: JSON.parse(body).password === 'KEY', sid: 'sid' } }), '/api/stats/summary': { queries: { total: 10, blocked: 2, percent_blocked: 20 }, gravity: { domains_being_blocked: 99 } }, '/api/dns/blocking': { blocking: 'disabled' } }, ['Queries', 10], { text: 'Blocking is off', state: 'warn' }],
    adguard: ['me:pa:ss', basicOk, { '/control/stats': { num_dns_queries: 10, num_blocked_filtering: 2, avg_processing_time: 0.01 }, '/control/status': { protection_enabled: true } }, ['Queries', 10]],
    seerr: ['KEY', x, { '/api/v1/request/count': { pending: 2, approved: 1, processing: 0, available: 5 } }, ['Waiting', 2]],
    tautulli: ['KEY', q => q.url.includes('apikey=KEY'), { '/api/v2': { response: { result: 'success', data: { stream_count: '1', total_bandwidth: 8000, sessions: [{ full_title: 'F', friendly_name: 'X', state: 'paused', progress_percent: '30' }] } } } }, ['Watching', 1], { text: 'F', note: 'X, paused', progress: 30 }],
    immich: ['KEY', x, { '/api/server/statistics': { photos: 5, videos: 1, usage: 100 } }, ['Photos', 5]],
    homeassistant: ['KEY', bearer, { '/api/template': '[1, 2, 3]' }, ['People home', 1]],
    uptimekuma: ['', () => true, { '/api/status-page/home': { publicGroupList: [{ monitorList: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] }] }, '/api/status-page/heartbeat/home': { heartbeatList: { 1: [{ status: 0 }, { status: 1 }], 2: [{ status: 0 }] }, uptimeList: { '1_24': 0.999 } } }, ['Up', 1], { text: 'B', note: 'Down', state: 'down' }, { detail: 'home' }],
    paperless: ['KEY', q => q.headers.authorization === 'Token KEY', { '/api/statistics/': { documents_total: 8, documents_inbox: 1 } }, ['Documents', 8]],
    audiobookshelf: ['KEY', bearer, { '/api/libraries': { libraries: [{ id: 'l1', name: 'Books' }] }, '/api/libraries/l1/stats': { totalItems: 12 } }, ['Books', 12]],
    nextcloud: ['KEY', q => q.headers['nc-token'] === 'KEY', { '/ocs/v2.php/apps/serverinfo/api/v1/info': { ocs: { data: { nextcloud: { storage: { num_files: 6 }, system: { freespace: 7 } }, activeUsers: { last24hours: 1 } } } } }, ['Files', 6]],
    speedtest: ['KEY', bearer, { '/api/v1/results/latest': { data: { download: 1000, upload: 500, ping: 9.5 } } }, ['Down', 8000]],
  };
  assert.deepEqual(Object.keys(cases).sort(), Object.keys(SERVICES).sort());
  for (const [name, [key, signed, answers, firstStat, firstRow, extra]] of Object.entries(cases)) {
    let wrong = 0;
    const base = await listen((q, s) => { let body = ''; q.on('data', d => { body += d; }); q.on('end', () => {
      if (!signed(q)) { wrong++; s.statusCode = 401; return s.end('{}'); }
      const a = answers[q.url.split('?')[0]]; if (a === undefined) { s.statusCode = 404; return s.end(); }
      const v = typeof a === 'function' ? a(q, s, body) : a; s.end(typeof v === 'string' ? v : JSON.stringify(v)); }); });
    const d = await service({ service: name, url: `${base}/`, detail: '', insecure: false, ...extra }, key).catch(e => assert.fail(`${name}: ${e.message}`));
    assert.deepEqual([d.stats[0].label, d.stats[0].value], firstStat, name); if (firstRow) assert.deepEqual(d.rows[0], firstRow, name); assert.equal(wrong, 0, name);
  }
});

test('a refused key is not tried again until it changes', async () => {
  let tries = 0; const base = await listen((q, s) => { tries++; if (q.headers['x-api-key'] !== 'RIGHT') s.statusCode = 401; s.end(JSON.stringify({ pending: 1 })); });
  const t = await boot(); await t.signIn();
  await t.save(cfg(tile({ id: 'sv', type: 'service', options: { service: 'seerr', url: base } })));
  assert.match((await t.call('GET', '/api/data/sv')).json.error, /Add its key/);
  await t.call('PUT', '/api/secret/sv', { value: 'WRONG' });
  for (let i = 0; i < 3; i++) assert.match((await t.call('GET', '/api/data/sv')).json.error, /refused/);
  assert.equal(tries, 1);
  await t.call('PUT', '/api/secret/sv', { value: 'RIGHT' });
  assert.equal((await t.call('GET', '/api/data/sv')).json.stats[0].value, 1);
});

test('an expired session signs in again, and a wrong app gives a clear message', async () => {
  let logins = 0, sid = '';
  const base = await listen((q, s) => { q.resume(); if (q.url === '/api/auth') { sid = `s${++logins}`; return s.end(JSON.stringify({ session: { valid: true, sid } })); } if (q.headers['x-ftl-sid'] !== sid) { s.statusCode = 401; return s.end('{}'); } s.end(JSON.stringify(q.url.includes('blocking') ? { blocking: 'enabled' } : { queries: { total: 1, blocked: 0, percent_blocked: 0 }, gravity: {} })); });
  const o = { service: 'pihole', url: base, detail: '' };
  await service(o, 'K'); await service(o, 'K'); assert.equal(logins, 1);
  sid = 'gone'; await service(o, 'K'); assert.equal(logins, 2);
  const other = await listen((q, s) => s.end('{"hello":1}')); await assert.rejects(service({ service: 'sonarr', url: other, detail: '' }, 'K'), /does not understand/);
});

test('Proxmox guests', async () => {
  const pve = await listen((q, s) => { assert.equal(q.url, '/api2/json/cluster/resources?type=vm'); assert.equal(q.headers.authorization, 'PVEAPIToken=u@pam!t=1');
    s.end(JSON.stringify({ data: [{ vmid: 101, name: 'web', type: 'lxc', node: 'pve', status: 'stopped' }, { vmid: 100, name: 'nas', type: 'qemu', node: 'pve', status: 'running', cpu: 0.126, mem: 1, maxmem: 4 }, { vmid: 900, name: 'base', type: 'qemu', template: 1, status: 'stopped' }] })); });
  const t = await boot(); await t.signIn(); await t.save(cfg(tile({ id: 'pg', type: 'proxmox', options: { url: pve } }))); await t.call('PUT', '/api/secret/pg', { value: 'u@pam!t=1' });
  const d = (await t.call('GET', '/api/data/pg')).json;
  assert.deepEqual([d.running, d.stopped], [1, 1]); assert.deepEqual(d.list[0], { id: 100, name: 'nas', kind: 'VM', node: 'pve', state: 'running', cpu: 13, mem: 25 });
});
