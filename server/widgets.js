import os from 'node:os';
import fs from 'node:fs';
import { request, getJson } from './request.js';
import { fail } from './config.js';
import { optionsOf, isHttpUrl } from '../shared/schema.js';

const need = (v, what) => { if (!v) throw fail(400, `Add ${what} in the tile settings`); return v; };
const join = (base, p) => base.replace(/\/+$/, '') + p;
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

const FETCHERS = { app, media, docker, system, api };
const cache = new Map();

export async function tileData(tile, ctx) {
  const run = FETCHERS[tile.type];
  if (!run) throw fail(404, 'This tile has no live data');
  const o = optionsOf(tile);
  const key = o.url ? ctx.secrets.get(tile.id, o.url) : '';
  const sig = JSON.stringify([tile.type, o, key, ctx.dockerApi]);
  const hit = cache.get(tile.id);
  if (hit && hit.sig === sig && Date.now() - hit.at < 4000) return hit.promise; // several open screens share one request
  const promise = run(o, key, ctx);
  if (cache.size > 500) cache.clear();
  cache.set(tile.id, { sig, at: Date.now(), promise });
  return promise;
}
