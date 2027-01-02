import { h, svgUse } from './dom.js';
import { WIDGETS, SERVICES, ENGINES, UPLOAD, optionsOf } from '/shared/schema.js';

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

// WMO weather codes, as Open-Meteo reports them.
function sky(code, day = true) {
  const [name, words] = code === 0 ? [day ? 'sun' : 'moon', 'Clear'] : code === 1 ? [day ? 'sun' : 'moon', 'Mostly clear'] : code === 2 ? [day ? 'partly' : 'partly-night', 'Partly cloudy'] : code === 3 ? ['cloud', 'Cloudy']
    : code <= 48 ? ['fog', 'Fog'] : code <= 57 ? ['rain', 'Drizzle'] : code <= 67 ? ['rain', 'Rain'] : code <= 77 ? ['snow', 'Snow'] : code <= 82 ? ['rain', 'Showers'] : code <= 86 ? ['snow', 'Snow showers'] : ['storm', 'Thunderstorm'];
  return { words, icon: svgUse(`/assets/weather.svg#${name}`, words) };
}
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const localDay = s => new Date(`${s}T12:00:00`); // a date without a time, read in this device's zone
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const when = (d, f) => d.toLocaleDateString(undefined, f);
const clockTime = s => new Date(s).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
// First and last day an event touches, in this device's zone. An event ending at midnight does not count for the next day.
const span = e => (e.allDay ? [e.start, e.end] : [ymd(new Date(e.start)), ymd(new Date(Math.max(new Date(e.start), new Date(e.end) - 1)))]);

function month(events) {
  const today = new Date(), first = new Date(today.getFullYear(), today.getMonth(), 1, 12);
  const locale = new Intl.Locale(navigator.language), start = ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 7) % 7;
  const lead = (first.getDay() - start + 7) % 7, last = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const cell = n => {
    const d = plus(first, n - 1), key = ymd(d), on = events.filter(e => { const [a, b] = span(e); return a <= key && key <= b; });
    const words = on.map(e => (e.allDay ? e.title : `${clockTime(e.start)} ${e.title}`)).join('\n');
    return h('div', { class: key === ymd(today) ? 'day today' : 'day', title: words, role: on.length ? 'img' : undefined, 'aria-label': on.length ? `${when(d, { month: 'long', day: 'numeric' })}: ${words}` : undefined },
      h('span', {}, String(n)), h('div', {}, on.slice(0, 3).map(e => h('i', { vars: { '--c': e.color } }))));
  };
  return h('div', { class: 'month' }, Array.from({ length: 7 }, (_, i) => h('span', { class: 'dim' }, when(new Date(2023, 0, 1 + start + i, 12), { weekday: 'short' }))),
    Array.from({ length: lead }, () => h('div')), Array.from({ length: last }, (_, i) => cell(i + 1)));
}

const number = (v, as) => {
  if (typeof v !== 'number') return String(v);
  if (as === 'bytes') return size(v);
  if (as === 'rate') return `${size(v)}/s`;
  if (as === 'bits') return v >= 1e9 ? `${(v / 1e9).toFixed(1)} Gbps` : `${Math.round(v / 1e6)} Mbps`;
  if (as === 'percent') return `${v.toFixed(v < 10 && v % 1 ? 1 : 0)}%`;
  if (as === 'ms') return `${v.toFixed(v < 10 ? 1 : 0)} ms`;
  return v >= 1e6 ? v.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 }) : v.toLocaleString();
};

const draw = {
  service(t, o, d) {
    if (!d) return waiting();
    return [d.stats.length > 0 && h('div', { class: 'counts' }, d.stats.map(s => h('div', {}, h('b', {}, number(s.value, s.as)), h('span', {}, s.label)))),
      d.rows.length > 0 && h('ul', { class: 'list' }, d.rows.map(r => h('li', { title: r.text }, r.state && h('span', { class: `dot ${r.state}` }), h('span', { class: 'grow' }, r.text),
        (r.note || r.date) && h('span', { class: 'dim' }, r.note ?? new Date(r.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })), r.progress !== undefined && [h('span', { class: 'dim' }, `${r.progress}%`), bar(r.progress)])))];
  },
  proxmox(t, o, d) {
    if (!d) return waiting();
    if (!d.running && !d.stopped) return note('Nothing is visible to this token. Give it the PVEAuditor role on /');
    return [h('p', { class: 'lead' }, `${d.running} running${d.stopped ? `, ${d.stopped} stopped` : ''}`),
      h('ul', { class: 'list' }, d.list.map(g => h('li', { title: `${g.kind} ${g.id} on ${g.node}` }, h('span', { class: `dot ${g.state === 'running' ? 'up' : 'down'}` }), h('span', { class: 'grow' }, g.name),
        h('span', { class: 'dim' }, g.state === 'running' ? `CPU ${g.cpu}%, memory ${g.mem}%` : g.state))))];
  },
  weather(t, o, d) {
    if (!d) return waiting();
    const now = sky(d.now.code, d.now.day);
    return [h('div', { class: 'now' }, now.icon, h('b', {}, `${d.now.temp}°`), h('div', {}, h('span', {}, now.words), h('span', { class: 'dim' }, d.place), h('span', { class: 'dim extra' }, `Feels like ${d.now.feels}°, wind ${d.wind}`))),
      o.days > 0 && h('div', { class: 'days' }, d.days.slice(1).map(x => h('div', {}, h('span', { class: 'dim' }, when(localDay(x.date), { weekday: 'short' })), sky(x.code).icon,
        h('span', { title: x.rain === null ? undefined : `${x.rain}% chance of rain or snow` }, h('b', {}, `${x.high}°`), ' ', h('span', { class: 'dim' }, `${x.low}°`)))))];
  },
  stocks(t, o, d) {
    if (!d) return waiting();
    const money = n => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 5 : 2 });
    return h('ul', { class: 'list' }, d.quotes.map(q => { const way = q.change > 0 ? 'rise' : q.change < 0 ? 'fall' : '';
      return h('li', {}, h('b', { class: 'grow' }, q.symbol), q.note ? h('span', { class: 'dim' }, q.note) : [h('span', { class: 'num' }, money(q.price)),
        h('span', { class: `num change ${way}`, title: `${q.change > 0 ? '+' : ''}${money(q.change)} today` }, `${way === 'rise' ? '▲' : way === 'fall' ? '▼' : ''} ${Math.abs(q.percent).toFixed(2)}%`)]); }));
  },
  calendar(t, o, d) {
    if (!d) return waiting();
    const problems = d.problems.map(p => h('p', { class: 'dim' }, p));
    if (o.view === 'month') return [!t.title && h('p', { class: 'lead' }, when(new Date(), { month: 'long', year: 'numeric' })), month(d.events), problems];
    const now = new Date(), today = ymd(now), end = ymd(plus(now, o.days - 1)), groups = new Map();
    for (const e of d.events) {
      const [a, b] = span(e), key = a < today ? today : a;
      if (b < today || key > end || (!e.allDay && new Date(e.end) < now && e.end !== e.start)) continue;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    const heading = k => (k === today ? 'Today' : k === ymd(plus(now, 1)) ? 'Tomorrow' : when(localDay(k), { weekday: 'long', month: 'short', day: 'numeric' }));
    return [groups.size ? h('div', { class: 'list agenda' }, [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, list]) => [h('h3', {}, heading(k)), h('ul', {}, list.map(e =>
      h('li', { title: e.calendar || undefined, vars: { '--c': e.color } }, h('span', { class: 'time' }, e.allDay ? 'All day' : span(e)[0] < k ? 'Ongoing' : clockTime(e.start)), h('span', { class: 'grow' }, e.title))))]))
      : !problems.length && note(`Nothing in the next ${o.days === 1 ? 'day' : `${o.days} days`}`), problems];
  },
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
  return h('div', { class: `body ${t.type}-body` }, t.type !== 'app' && t.title && h('h2', {}, t.type === 'service' ? link(o.url, true, { class: 'head' }, icon(SERVICES[o.service].icon, t.title), t.title) : t.title), body);
}
export const nameOf = t => t.title || WIDGETS[t.type].name;
