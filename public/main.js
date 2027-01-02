import { $, h, api, toast } from './dom.js';
import { paintBoard, tileVars, tileLook } from './look.js';
import { renderTile, nameOf, openSearch } from './tiles.js';
import { WIDGETS, optionsOf } from '/shared/schema.js';
import { drawPanel } from './editor.js';

export const S = { config: null, rev: '', keys: [], docker: false, boardId: '', selected: '', editing: false, tab: 'add' };
const live = new Map(); // tile id -> { data, due, busy }
const undo = [], redo = [];
let lastKey = '', lastAt = 0, saveTimer, saving = null, dirty = false, syncing = false, grid;

export const board = () => S.config.boards.find(b => b.id === S.boardId) ?? S.config.boards[0];
export const tileOf = id => board().tiles.find(t => t.id === id);
export const selectedTile = () => (S.selected ? tileOf(S.selected) : undefined);
const snapshot = () => JSON.stringify(S.config);

// Every edit goes through here: it records one undo step, applies the change, and saves.
export function change(key, fn, { panel = true } = {}) {
  const now = Date.now();
  if (key !== lastKey || now - lastAt > 1200) { undo.push(snapshot()); if (undo.length > 100) undo.shift(); }
  lastKey = key; lastAt = now; redo.length = 0;
  fn(); paint({ panel }); queueSave();
}
function step(from, to) {
  if (!from.length) return;
  to.push(snapshot()); S.config = JSON.parse(from.pop()); lastKey = '';
  paint(); queueSave();
}
function queueSave() { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(() => flush().catch(() => {}), 500); }

export async function flush() {
  clearTimeout(saveTimer);
  if (saving) await saving.catch(() => {});
  if (!dirty) return;
  dirty = false;
  const before = JSON.parse(snapshot());
  saving = api('PUT', '/api/config', { config: S.config, rev: S.rev });
  try { const r = await saving; S.rev = r.rev; S.keys = r.keys; refreshChanged(before); }
  catch (e) {
    if (e.status === 409) { undo.push(JSON.stringify(before)); await load(); toast(`${e.message}, so it was reloaded. Undo brings your version back`); }
    else { dirty = true; toast(`Not saved. ${e.message}`, { label: 'Try again', run: () => flush().catch(() => {}) }); }
    throw e;
  } finally { saving = null; }
}
// Fetch again only for tiles whose options changed.
const seenOptions = new Map();
function refreshChanged(cfg) {
  for (const b of cfg.boards) for (const t of b.tiles) {
    const sig = JSON.stringify(t.options ?? {});
    if (seenOptions.has(t.id) && seenOptions.get(t.id) !== sig) refresh(t.id);
    seenOptions.set(t.id, sig);
  }
}
export function refresh(id) { const l = live.get(id); if (l) { l.due = 0; l.stale = true; } }

export async function load(r) {
  r ??= await api('GET', '/api/config');
  Object.assign(S, { config: r.config, rev: r.rev, keys: r.keys, docker: r.docker }); dirty = false;
  $('#banner').hidden = !r.error;
  $('#banner').textContent = r.error ? `${r.error}. ${r.config ? 'Showing the last version that worked.' : 'Fix the file and reload this page.'}` : '';
  if (S.config) { refreshChanged(S.config); paint(); }
}

function drawTile(t) {
  const el = $(`.grid-stack-item[gs-id="${t.id}"]`);
  if (!el) return;
  const c = $('.grid-stack-item-content', el);
  const typing = !S.editing && c.contains(document.activeElement) && document.activeElement.matches('input');
  if (typing) return;
  const focus = c.contains(document.activeElement) ? [...c.querySelectorAll('a')].indexOf(document.activeElement) : -1;
  const scroll = $('.list', c)?.scrollTop ?? 0;
  c.removeAttribute('style');
  for (const [k, v] of Object.entries(tileVars(tileLook(t.style)))) c.style.setProperty(k, v);
  const body = renderTile(t, live.get(t.id)?.data);
  body.inert = S.editing;
  c.replaceChildren(body);
  if (scroll && $('.list', c)) $('.list', c).scrollTop = scroll;
  if (focus >= 0) c.querySelectorAll('a')[focus]?.focus();
  el.classList.toggle('selected', S.editing && S.selected === t.id);
  if (S.editing) { el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', `${nameOf(t)}. Enter to edit, arrows to move, Shift and arrows to resize`); }
  else for (const a of ['tabindex', 'role', 'aria-label']) el.removeAttribute(a);
}

export function paint({ panel = true } = {}) {
  const b = board(); S.boardId = b.id;
  if (S.selected && !tileOf(S.selected)) S.selected = '';
  document.title = S.config.title; $('#title').textContent = S.config.title;
  $('#tabs').replaceChildren(...S.config.boards.map(x => h('a', { href: `#${x.id}`, 'aria-current': x.id === b.id ? 'page' : undefined }, x.name)));
  const s = paintBoard(b);
  syncing = true;
  grid.margin(s.gap); grid.cellHeight(s.rowHeight);
  grid.load(b.tiles.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })), true);
  syncing = false;
  for (const t of b.tiles) { if (WIDGETS[t.type].live && !live.has(t.id)) live.set(t.id, { due: 0 }); drawTile(t); }
  $('#empty').hidden = b.tiles.length > 0;
  $('#empty').textContent = S.editing ? 'Pick something from Add to place the first tile.' : 'This board is empty. Press Edit to add tiles.';
  document.body.classList.toggle('editing', S.editing);
  $('#edit').textContent = S.editing ? 'Done' : 'Edit'; $('#edit').setAttribute('aria-pressed', S.editing);
  $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length;
  grid.setStatic(!S.editing || grid.getColumn() !== 12);
  $('#panel').hidden = !S.editing;
  if (S.editing && panel) drawPanel($('#panel'));
}

export function select(id) { S.selected = id; lastKey = ''; paint(); if (id) $('#panel').scrollTop = 0; }

export function addTile(type, extra = {}) {
  const w = WIDGETS[type].w, ht = WIDGETS[type].h, b = board();
  const hit = (x, y) => b.tiles.some(t => x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + ht > t.y);
  let spot;
  for (let y = 0; !spot; y++) for (let x = 0; x + w <= 12; x++) if (!hit(x, y)) { spot = { x, y }; break; }
  const id = `${type}-${Array.from(crypto.getRandomValues(new Uint8Array(4)), n => n.toString(16).padStart(2, '0')).join('')}`;
  change(`add-${id}`, () => b.tiles.push({ id, type, ...(type === 'app' ? { title: 'New app' } : WIDGETS[type].title ? { title: WIDGETS[type].title } : {}), ...spot, w, h: ht, ...extra }));
  $(`.grid-stack-item[gs-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  return id;
}

async function poll(id, type, l) {
  l.busy = true; l.stale = false;
  try { l.data = await api('GET', `/api/data/${encodeURIComponent(id)}`); } catch (e) { l.data = type === 'app' ? { up: false, note: e.message } : { error: e.message }; }
  l.busy = false; l.due = l.stale ? 0 : Date.now() + WIDGETS[type].refresh * 1000;
  const t = tileOf(id); if (t) drawTile(t);
}
let clockText = '';
setInterval(() => {
  if (document.hidden || !S.config) return;
  const saved = !dirty && !saving, second = Math.floor(Date.now() / 1000), minute = Math.floor(second / 60);
  for (const t of board().tiles) {
    const l = live.get(t.id);
    if (l && saved && !l.busy && Date.now() >= l.due) poll(t.id, t.type, l);
    if (t.type === 'clock' && (optionsOf(t).seconds || clockText !== minute)) drawTile(t);
  }
  clockText = minute;
}, 1000);
setInterval(async () => { // pick up edits made to the file by hand
  if (document.hidden || S.editing || dirty || saving) return;
  try { if ((await api('GET', '/api/rev')).rev !== S.rev && !S.editing) await load(); } catch { /* server restarting */ }
}, 10_000);

// Quick find: press / anywhere.
const q = $('#q'), hits = $('#hits');
let found = [], at = 0;
function find() {
  const s = q.value.toLowerCase().trim(); at = 0;
  const all = S.config.boards.flatMap(b => b.tiles).flatMap(t => t.type === 'app' ? [{ name: nameOf(t), url: optionsOf(t).url }] : t.type === 'bookmarks' ? optionsOf(t).links.map(l => ({ name: l.name || l.url, url: l.url })) : []);
  found = s ? all.filter(a => a.url && a.name.toLowerCase().includes(s)).slice(0, 6) : [];
  if (s) found.push({ name: `Search the web for “${q.value.trim()}”`, web: q.value });
  showHits();
}
function showHits() { hits.hidden = !found.length; hits.replaceChildren(...found.map((f, i) => h('li', { class: i === at ? 'on' : undefined, onmousedown: e => { e.preventDefault(); go(f); } }, f.name))); }
function go(f) {
  if (f?.web) openSearch(optionsOf(S.config.boards.flatMap(b => b.tiles).find(t => t.type === 'search') ?? { type: 'search' }).engine, f.web);
  else if (f) window.open(f.url, '_blank', 'noopener');
  q.value = ''; find(); q.blur();
}
q.addEventListener('input', find);
q.addEventListener('blur', () => { hits.hidden = true; });
q.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % (found.length || 1); showHits(); }
  else if (e.key === 'Enter') go(found[at]);
  else if (e.key === 'Escape') { q.value = ''; find(); q.blur(); }
});

$('#edit').addEventListener('click', async () => { if (!S.config) return; if (S.editing) { try { await flush(); } catch { return; } } S.editing = !S.editing; S.selected = ''; paint(); });
$('#undo').addEventListener('click', () => step(undo, redo));
$('#redo').addEventListener('click', () => step(redo, undo));
addEventListener('hashchange', () => { S.boardId = location.hash.slice(1); S.selected = ''; if (S.config) paint(); });
addEventListener('beforeunload', e => { if (dirty || saving) e.preventDefault(); });
addEventListener('keydown', e => {
  const typing = e.target.matches('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select');
  if (e.key === '/' && !typing) { e.preventDefault(); q.focus(); return; }
  if (!S.editing || typing) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); return; }
  if (e.key === 'Escape') return select('');
  const item = e.target.closest?.('.grid-stack-item'); if (!item) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return select(item.getAttribute('gs-id')); }
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d || grid.getColumn() !== 12) return;
  e.preventDefault();
  const t = tileOf(item.getAttribute('gs-id'));
  if (e.shiftKey) grid.update(item, { w: Math.min(12 - t.x, Math.max(1, t.w + d[0])), h: Math.min(24, Math.max(1, t.h + d[1])) });
  else grid.update(item, { x: Math.min(12 - t.w, Math.max(0, t.x + d[0])), y: Math.max(0, t.y + d[1]) });
});
$('.grid-stack').addEventListener('click', e => { if (S.editing) { const i = e.target.closest('.grid-stack-item'); if (i) select(i.getAttribute('gs-id')); } });

grid = window.GridStack.init({ column: 12, float: true, animate: true, staticGrid: true, sizeToContent: false, alwaysShowResizeHandle: true, resizable: { handles: 'se' },
  columnOpts: { breakpointForWindow: true, layout: 'list', breakpoints: [{ w: 900, c: 6 }, { w: 560, c: 4 }] } });
grid.on('change', (_, nodes) => {
  if (syncing || !S.editing || grid.getColumn() !== 12) return;
  change('move', () => { for (const n of nodes) { const t = tileOf(n.id); if (t) Object.assign(t, { x: n.x, y: n.y, w: n.w, h: n.h }); } }, { panel: false });
  lastKey = '';
});
matchMedia('(max-width: 900px)').addEventListener('change', () => S.config && paint());
S.boardId = location.hash.slice(1);
load().catch(e => { $('#banner').hidden = false; $('#banner').textContent = e.message; });
