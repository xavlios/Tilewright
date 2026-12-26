import { h } from './dom.js';
import { WIDGETS, ENGINES, UPLOAD, optionsOf } from '/shared/schema.js';

const size = n => { const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let i = 0; while (n >= 1024 && i < 5) { n /= 1024; i++; } return `${n < 10 && i ? n.toFixed(1) : Math.round(n)} ${u[i]}`; };
const age = s => { const d = Math.floor(s / 86400), hr = Math.floor(s % 86400 / 3600); return d ? `${d}d ${hr}h` : hr ? `${hr}h ${Math.floor(s % 3600 / 60)}m` : `${Math.floor(s / 60)}m`; };
const link = (url, newTab, props, ...kids) => h('a', { href: url || undefined, target: newTab ? '_blank' : undefined, rel: 'noopener noreferrer', ...props }, ...kids);
const bar = (pct, warn) => h('div', { class: `bar${warn ? ' warn' : ''}`, vars: { '--pct': `${pct}%` } });
const note = text => h('p', { class: 'note' }, text);
const waiting = () => note('Loading');

export const iconUrl = v => (UPLOAD.test(v) ? `/uploads/${v.slice(7)}` : `/icons/${encodeURIComponent(v)}`);
export function icon(value, name) {
  const letter = () => h('span', { class: 'letter', 'aria-hidden': 'true' }, [...(name || '?').trim()][0]?.toUpperCase() ?? '?');
  if (!value) return letter();
  const img = h('img', { class: 'icon', src: iconUrl(value), alt: '', draggable: 'false' });
  img.addEventListener('error', () => img.replaceWith(letter()));
  return img;
}

export function openSearch(engine, q) { if (q.trim()) window.open(ENGINES[engine][1] + encodeURIComponent(q.trim()), '_blank', 'noopener'); }

const draw = {
  app(t, o, d) {
    const name = t.title || 'New app';
    const state = !o.status ? null : !d ? 'wait' : d.up ? 'up' : 'down';
    const words = { wait: 'Checking', up: `Up, ${d?.ms} ms`, down: `Down. ${d?.note ?? ''}` }[state];
    return link(o.url, o.newTab, { class: 'app' }, state && h('span', { class: `dot ${state}`, title: words, role: 'img', 'aria-label': words }), icon(o.icon, name), h('span', { class: 'name' }, name));
  },
  media(t, o, d) {
    if (!d) return waiting();
    const n = d.playing.length;
    return [
      h('p', { class: 'lead' }, n ? `${n} watching` : 'Nobody is watching'),
      h('ul', { class: 'list' }, d.playing.map(p => h('li', {}, h('span', { class: 'grow' }, p.title), h('span', { class: 'dim' }, p.paused ? `${p.user}, paused` : p.user), bar(p.progress)))),
      h('div', { class: 'counts' }, d.counts.map(c => h('div', {}, h('b', {}, c.count.toLocaleString()), h('span', {}, c.name)))),
    ];
  },
  docker(t, o, d) {
    if (!d) return waiting();
    return [h('p', { class: 'lead' }, `${d.running} running${d.stopped ? `, ${d.stopped} stopped` : ''}`),
      h('ul', { class: 'list' }, d.list.map(c => { const s = c.state !== 'running' ? 'down' : c.sick ? 'warn' : 'up';
        return h('li', { title: c.status }, h('span', { class: `dot ${s}` }), h('span', { class: 'grow' }, c.name), h('span', { class: 'dim' }, c.sick ? 'unhealthy' : c.state)); }))];
  },
  system(t, o, d) {
    if (!d) return waiting();
    const row = (name, pct, detail) => h('div', { class: 'meter' }, h('span', {}, name), bar(pct, pct >= 90), h('b', {}, `${pct}%`), h('span', { class: 'dim' }, detail));
    return h('div', { class: 'meters' }, row('CPU', d.cpu, `up ${age(d.uptime)}`), row('Memory', d.mem.pct, `${size(d.mem.used)} of ${size(d.mem.total)}`), row('Disk', d.disk.pct, `${size(d.disk.used)} of ${size(d.disk.total)}`));
  },
  clock(t, o) {
    const now = new Date();
    const fmt = x => { try { return new Intl.DateTimeFormat(undefined, { ...x, timeZone: o.zone || undefined }).format(now); } catch { return null; } };
    const time = fmt({ hour: 'numeric', minute: '2-digit', second: o.seconds ? '2-digit' : undefined, hour12: o.hour12 });
    if (!time) return note('That time zone is not known. Try America/New_York');
    return h('div', { class: 'clock', vars: { '--chars': time.length } }, h('b', {}, time), o.date && h('span', {}, fmt({ weekday: 'long', month: 'long', day: 'numeric' })));
  },
  search(t, o) {
    const input = h('input', { type: 'search', placeholder: `Search ${ENGINES[o.engine][0]}`, 'aria-label': `Search ${ENGINES[o.engine][0]}`, autocomplete: 'off' });
    return h('form', { class: 'search', onsubmit: e => { e.preventDefault(); openSearch(o.engine, input.value); input.value = ''; } }, input);
  },
  bookmarks(t, o) {
    const links = o.links.filter(l => l.url);
    if (!links.length) return note('Add links in the tile settings');
    return h('ul', { class: 'list' }, links.map(l => h('li', {}, link(l.url, true, { class: 'grow' }, l.name || new URL(l.url).hostname))));
  },
  api(t, o, d) {
    if (!d) return waiting();
    if (!d.values.length) return note('Connected. Add values in the tile settings');
    return h('div', { class: 'values' }, d.values.map(v => h('div', {}, h('b', {}, v.value === null ? 'No value' : v.value, v.value !== null && v.unit ? h('small', {}, ` ${v.unit}`) : null), h('span', {}, v.label))));
  },
};

export function renderTile(t, data) {
  const o = optionsOf(t);
  let body = data?.error ? note(data.error) : null;
  try { body ??= draw[t.type](t, o, data); } catch (e) { console.error(e); body = note('This tile could not be drawn'); }
  return h('div', { class: `body ${t.type}-body` }, t.type !== 'app' && t.title && h('h2', {}, t.title), body);
}
export const nameOf = t => t.title || WIDGETS[t.type].name;
