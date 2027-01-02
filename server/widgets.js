import os from 'node:os';
import fs from 'node:fs';
import { request, getJson, getText } from './request.js';
import { service } from './services.js';
import { parseCalendar } from './calendar.js';
import { fail } from './config.js';
import { optionsOf, isHttpUrl, WIDGETS, SERVICES } from '../shared/schema.js';

const need = (v, what) => { if (!v) throw fail(400, `Add ${what} in the tile settings`); return v; };
const join = (base, p) => base.replace(/\/+$/, '') + p;
const needKey = (o, key) => (SERVICES[o.service].optional ? key : need(key, 'its key'));
const pct = (a, b) => (b > 0 && a >= 0 ? Math.min(100, Math.round(a / b * 100)) : 0);

async function app(o) {
  if (!o.status) return { off: true };
  try {
    const r = await request(need(o.ping || o.url, 'an address'), { insecure: o.insecure, headOnly: true });
    return { up: r.status < 500, ms: r.ms, note: r.status < 500 ? '' : `Error ${r.status}` };
  } catch (e) { return { up: false, note: e.message }; }
}

async function media(o, key) {
  need(o.url, 'an address'); need(key, 'an API key');
  if (o.server === 'jellyfin') {
    const opt = { insecure: o.insecure, headers: { authorization: `MediaBrowser Token="${key.replace(/["\\]/g, '')}"` } };
    const [sessions, n] = await Promise.all([getJson(join(o.url, '/Sessions'), opt), getJson(join(o.url, '/Items/Counts'), opt)]);
    return {
      playing: sessions.filter(s => s.NowPlayingItem).map(s => ({
        title: [s.NowPlayingItem.SeriesName, s.NowPlayingItem.Name].filter(Boolean).join(': '), user: s.UserName ?? '',
        paused: !!s.PlayState?.IsPaused, progress: pct(s.PlayState?.PositionTicks, s.NowPlayingItem.RunTimeTicks) })),
      counts: [['Movies', n.MovieCount], ['Shows', n.SeriesCount], ['Songs', n.SongCount]].filter(c => c[1]).map(([name, count]) => ({ name, count })),
    };
  }
  const opt = { insecure: o.insecure, headers: { 'x-plex-token': key } };
  const [s, l] = await Promise.all([getJson(join(o.url, '/status/sessions'), opt), getJson(join(o.url, '/library/sections'), opt)]);
  const counts = await Promise.all((l.MediaContainer?.Directory ?? []).slice(0, 8).map(async d => {
    const r = await getJson(join(o.url, `/library/sections/${encodeURIComponent(d.key)}/all?X-Plex-Container-Start=0&X-Plex-Container-Size=0`), opt);
    return { name: d.title, count: r.MediaContainer?.totalSize ?? 0 };
  }));
  return {
    playing: (s.MediaContainer?.Metadata ?? []).map(m => ({
      title: [m.grandparentTitle, m.title].filter(Boolean).join(': '), user: m.User?.title ?? '',
      paused: m.Player?.state === 'paused', progress: pct(m.viewOffset, m.duration) })),
    counts,
  };
}

async function containers(ctx) {
  if (!ctx.dockerApi) throw fail(400, 'Docker is not connected. See the README');
  return getJson(join(ctx.dockerApi, '/containers/json?all=1'));
}
const cname = c => (c.Names?.[0] ?? c.Id.slice(0, 12)).replace(/^\//, '');

async function docker(o, key, ctx) {
  const all = (await containers(ctx)).map(c => ({ name: cname(c), state: c.State, status: c.Status, sick: /unhealthy/.test(c.Status) }))
    .sort((a, b) => (a.state === 'running') - (b.state === 'running') || a.name.localeCompare(b.name));
  const running = all.filter(c => c.state === 'running');
  return { running: running.length, stopped: all.length - running.length,
    list: o.show === 'running' ? running : o.show === 'stopped' ? all.filter(c => c.state !== 'running') : all };
}

// Containers offered as ready-made app tiles. Understands Homepage's labels too.
export async function discover(ctx, icons, host) {
  return (await containers(ctx)).map(c => {
    const L = c.Labels ?? {}, label = k => L[`tilewright.${k}`] ?? L[`homepage.${k === 'url' ? 'href' : k}`];
    const port = (c.Ports ?? []).filter(p => p.PublicPort && p.Type === 'tcp').sort((a, b) => a.PublicPort - b.PublicPort)[0]?.PublicPort;
    const image = c.Image.split('@')[0].split('/').at(-1).split(':')[0].toLowerCase();
    const wanted = (label('icon') ?? '').replace(/\.(svg|png|webp)$/, '');
    const url = label('url') ?? (port ? `http${port === 443 || port === 8443 ? 's' : ''}://${host}:${port}` : '');
    return { name: (label('name') ?? cname(c)).slice(0, 80), url: isHttpUrl(url) ? url : '',
      icon: [wanted, image, cname(c).toLowerCase()].find(i => icons.has(i)) ?? '' };
  }).filter(c => c.url).sort((a, b) => a.name.localeCompare(b.name));
}

const cpuTotals = () => os.cpus().reduce((a, c) => {
  const t = Object.values(c.times).reduce((x, y) => x + y, 0);
  return { idle: a.idle + c.times.idle, total: a.total + t };
}, { idle: 0, total: 0 });
let lastCpu = cpuTotals();

async function system(o, key) {
  if (o.source === 'proxmox') {
    need(o.url, 'the Proxmox address'); need(key, 'a Proxmox API token');
    const { data: d } = await getJson(join(o.url, `/api2/json/nodes/${encodeURIComponent(o.node)}/status`), { insecure: o.insecure, headers: { authorization: `PVEAPIToken=${key}` } });
    if (!d) throw fail(502, 'Proxmox sent no data. Check the node name');
    return { cpu: Math.round((d.cpu ?? 0) * 100), mem: use(d.memory?.used, d.memory?.total), disk: use(d.rootfs?.used, d.rootfs?.total), uptime: d.uptime };
  }
  const now = cpuTotals(), prev = lastCpu;
  if (now.total - prev.total > 500) lastCpu = now;
  let free = os.freemem();
  try { free = Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1]) * 1024; } catch { /* not Linux */ }
  const s = await fs.promises.statfs('/');
  return { cpu: pct(now.total - prev.total - (now.idle - prev.idle), now.total - prev.total), mem: use(os.totalmem() - free, os.totalmem()),
    disk: use((s.blocks - s.bfree) * s.bsize, s.blocks * s.bsize), uptime: os.uptime() };
}
const use = (used = 0, total = 0) => ({ used, total, pct: pct(used, total) });

export function pluck(value, path) {
  for (const k of path.replace(/\[(\w+)\]/g, '.$1').split('.').filter(Boolean)) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, k)) return undefined;
    value = value[k];
  }
  return value;
}
async function api(o, key) {
  if (key && !o.header) throw fail(400, 'Add the key header name in the tile settings');
  const headers = key ? { [o.header]: key } : {};
  const json = await getJson(need(o.url, 'an address'), { insecure: o.insecure, headers });
  return { values: o.fields.map(f => {
    const v = pluck(json, f.path ?? '');
    return { label: f.label || f.path || '', unit: f.unit ?? '', value: v === undefined || v === null ? null : typeof v === 'object' ? (Array.isArray(v) ? v.length : '{ }') : String(v).slice(0, 200) };
  }) };
}

const places = new Map();
async function weather(o, key, { services }) {
  const name = need(o.place.trim(), 'a place');
  let at = places.get(name.toLowerCase());
  if (!at) {
    const r = await getJson(`${services.geocoding ?? 'https://geocoding-api.open-meteo.com'}/v1/search?count=1&name=${encodeURIComponent(name)}`);
    at = r.results?.[0];
    if (!at) throw fail(404, 'That place was not found. Try the city and state or country, like Boston, Massachusetts');
    if (places.size > 200) places.clear();
    places.set(name.toLowerCase(), at);
  }
  const us = o.units === 'us';
  const q = new URLSearchParams({ latitude: at.latitude, longitude: at.longitude, timezone: 'auto', forecast_days: String(o.days + 1),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    temperature_unit: us ? 'fahrenheit' : 'celsius', wind_speed_unit: us ? 'mph' : 'kmh' });
  const { current: c, daily: d } = await getJson(`${services.weather ?? 'https://api.open-meteo.com'}/v1/forecast?${q}`);
  if (!c || !d) throw fail(502, 'The weather service sent no forecast');
  const day = i => ({ date: d.time[i], code: d.weather_code[i], high: Math.round(d.temperature_2m_max[i]), low: Math.round(d.temperature_2m_min[i]), rain: d.precipitation_probability_max[i] ?? null });
  return { place: [at.name, at.admin1 ?? at.country].filter(Boolean).join(', '), wind: `${Math.round(c.wind_speed_10m)} ${us ? 'mph' : 'km/h'}`,
    now: { temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), code: c.weather_code, day: c.is_day === 1 }, days: d.time.map((_, i) => day(i)) };
}

async function stocks(o, key, { services }) {
  const symbols = [...new Set(o.symbols.toUpperCase().split(/[\s,]+/).filter(Boolean))];
  need(symbols.length, 'at least one symbol'); need(key, 'a free Finnhub API key');
  if (symbols.length > 20 || symbols.some(s => !/^[A-Z0-9.:^_-]{1,30}$/.test(s))) throw fail(400, 'Use up to 20 symbols like AAPL, separated by commas');
  return { quotes: await Promise.all(symbols.map(async symbol => {
    const r = await request(`${services.finnhub ?? 'https://finnhub.io'}/api/v1/quote?symbol=${encodeURIComponent(symbol)}`, { headers: { 'x-finnhub-token': key } });
    if (r.status === 401) throw fail(502, 'Finnhub refused the key');
    if (r.status === 429) throw fail(502, 'Finnhub allows 60 lookups a minute. Use fewer symbols');
    if (r.status === 403) return { symbol, note: 'Not in your plan' };
    let q; try { q = JSON.parse(r.body); } catch { /* reported below */ }
    if (r.status !== 200 || !q) throw fail(502, `Finnhub answered with an error (${r.status})`);
    return q.c ? { symbol, price: q.c, change: q.d ?? 0, percent: q.dp ?? 0 } : { symbol, note: 'Not found' }; // unknown symbols come back as zeros
  })) };
}

// shortcut: feeds are parsed on the main thread, move to a worker if calendars over 10 MB are needed
async function calendar(o, key, { secrets }, id) {
  const now = new Date(), from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 8 * 86400_000, to = now.getTime() + 45 * 86400_000;
  const feeds = o.calendars.filter(c => c.id).map(c => ({ ...c, link: secrets.link(`${id}.${c.id}`) }));
  if (!feeds.length && o.view === 'agenda') throw fail(400, 'Add a calendar in the tile settings');
  const events = [], problems = [];
  await Promise.all(feeds.map(async c => {
    const label = c.name || 'A calendar';
    if (!c.link) return problems.push(`${label} needs its link`);
    let text;
    try { text = await getText(c.link, { max: 10_000_000, timeout: 15_000 }); } catch (e) { return problems.push(`${label}: ${e.message}`); }
    try { const p = parseCalendar(text, from, to); for (const e of p.events) events.push({ ...e, color: c.color ?? '#6fc3b2', calendar: c.name || p.name }); }
    catch { problems.push(`${label}: that link is not an iCal calendar`); }
  }));
  events.sort((a, b) => a.at - b.at || a.title.localeCompare(b.title));
  return { events: events.slice(0, 1000).map(({ at, ...e }) => e), problems };
}

// Virtual machines and containers on every node the token can see.
async function proxmox(o, key) {
  need(o.url, 'the Proxmox address'); need(key, 'a Proxmox API token');
  const { data } = await getJson(join(o.url, '/api2/json/cluster/resources?type=vm'), { insecure: o.insecure, headers: { authorization: `PVEAPIToken=${key}` } });
  const all = (data ?? []).filter(g => !g.template).map(g => ({ id: g.vmid, name: g.name ?? `${g.vmid}`, kind: g.type === 'lxc' ? 'Container' : 'VM', node: g.node, state: g.status, cpu: Math.round((g.cpu ?? 0) * 100), mem: pct(g.mem, g.maxmem) }))
    .sort((a, b) => (b.state === 'running') - (a.state === 'running') || a.name.localeCompare(b.name));
  const running = all.filter(g => g.state === 'running');
  return { running: running.length, stopped: all.length - running.length, list: o.show === 'running' ? running : o.show === 'stopped' ? all.filter(g => g.state !== 'running') : all };
}

const FETCHERS = { proxmox, service: (o, key) => service({ ...o, url: need(o.url, 'an address') }, SERVICES[o.service].key ? needKey(o, key) : ''), app, media, docker, system, api, weather, stocks, calendar };
const cache = new Map();
export const forget = id => cache.delete(id);

export async function tileData(tile, ctx) {
  const run = FETCHERS[tile.type];
  if (!run) throw fail(404, 'This tile has no live data');
  const o = optionsOf(tile);
  const address = WIDGETS[tile.type].host ?? o.url;
  const key = address ? ctx.secrets.get(tile.id, address) : tile.type === 'calendar' ? o.calendars.map(c => ctx.secrets.link(`${tile.id}.${c.id}`)).join() : '';
  const sig = JSON.stringify([tile.type, o, key, ctx.dockerApi]);
  const hit = cache.get(tile.id);
  if (hit && hit.sig === sig && Date.now() - hit.at < hit.keep) return hit.promise; // several open screens share one request
  const promise = run(o, key, ctx, tile.id);
  if (cache.size > 500) cache.clear();
  // Outside services are asked once per refresh however many screens are open; failures are retried soon.
  const entry = { sig, at: Date.now(), promise, keep: Math.max(4000, WIDGETS[tile.type].refresh >= 60 ? WIDGETS[tile.type].refresh * 1000 - 2000 : 0) };
  // A refused key waits: several apps lock an address out after a few wrong tries. Changing or re-saving the key tries at once.
  promise.catch(e => { entry.keep = e.refused ? 600_000 : 4000; });
  cache.set(tile.id, entry);
  return promise;
}
