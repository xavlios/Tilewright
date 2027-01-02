import { h, api, toast, $ } from './dom.js';
import { S, board, tileOf, selectedTile, change, select, addTile, flush, load, refresh } from './main.js';
import { WIDGETS, SERVICES, TILE_STYLE, BOARD_STYLE, checkFields, optionsOf, isHttpUrl } from '/shared/schema.js';
import { boardStyle, tileLook, THEMES } from './look.js';
import { iconUrl, nameOf } from './tiles.js';

const button = (label, onclick, cls) => h('button', { type: 'button', onclick, class: cls }, label);
const clone = x => JSON.parse(JSON.stringify(x));
let uid = 0;

function pickFile(accept) {
  return new Promise(r => { const i = h('input', { type: 'file', accept }); i.addEventListener('change', () => r(i.files[0])); i.click(); });
}
async function uploadImage() {
  const f = await pickFile('image/png,image/jpeg,image/webp'); if (!f) return null;
  if (f.size > 8_000_000) { toast('Images can be up to 8 MB'); return null; }
  try { return (await api('POST', '/api/upload', f)).value; } catch (e) { toast(e.message); return null; }
}

// One control per schema type. set(value) applies live; set(undefined) removes the override.
function field(key, f, value, set, { overridden, tile } = {}) {
  const id = `f${++uid}`, reset = overridden && button('Reset', () => set(undefined, true), 'link');
  const row = (control, extra) => h('div', { class: `field ${f.type}` }, h('label', { for: id }, f.label), reset, control, f.hint && h('p', { class: 'hint' }, f.hint), extra);
  switch (f.type) {
    case 'bool': return h('div', { class: 'field bool' }, h('label', { for: id }, f.label), h('input', { id, type: 'checkbox', role: 'switch', checked: value, onchange: e => set(e.target.checked) }), f.hint && h('p', { class: 'hint' }, f.hint));
    case 'select': return row(h('select', { id, onchange: e => set(e.target.value) }, Object.entries(f.options).map(([k, v]) => h('option', { value: k, selected: k === value }, v))));
    case 'number': {
      const out = h('output', { for: id }, `${value}${f.unit}`);
      return row([h('input', { id, type: 'range', min: f.min, max: f.max, step: f.step, value, oninput: e => { out.textContent = `${e.target.value}${f.unit}`; set(Number(e.target.value)); } }), out]);
    }
    case 'color': {
      const hex = h('input', { type: 'text', value, maxlength: 7, 'aria-label': `${f.label} hex code`, spellcheck: 'false', oninput: e => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) { box.value = e.target.value; set(e.target.value); } } });
      const box = h('input', { id, type: 'color', value, oninput: e => { hex.value = e.target.value; set(e.target.value); } });
      return row([box, hex]);
    }
    case 'image': return h('div', { class: 'field image' }, h('span', { class: 'label' }, f.label),
      h('div', { class: 'buttons' }, button(value ? 'Replace' : 'Upload', async () => { const v = await uploadImage(); if (v) set(v, true); }), value && button('Remove', () => set(undefined, true))));
    case 'icon': return iconField(id, f, value, set);
    case 'list': return listField(f, value, set, tile);
    case 'url': {
      const err = h('p', { class: 'hint error' });
      return row(h('input', { id, type: 'url', value, maxlength: 2000, placeholder: 'http://', spellcheck: 'false', oninput: e => {
        const v = e.target.value.trim(), ok = !v || isHttpUrl(v); err.textContent = ok ? '' : 'Start with http:// or https://'; if (ok) set(v || undefined); } }), err);
    }
    default: return row(h('input', { id, type: 'text', value, maxlength: 300, oninput: e => set(e.target.value || undefined) }));
  }
}

function iconField(id, f, value, set) {
  const grid = h('div', { class: 'icons' }); let t;
  const search = async q => {
    try {
      const names = await api('GET', `/api/icons?q=${encodeURIComponent(q)}`);
      grid.replaceChildren(...(names.length ? names.slice(0, 18).map(n => h('button', { type: 'button', title: n, 'aria-label': n, onclick: () => set(n, true) }, h('img', { src: iconUrl(n), alt: '', loading: 'lazy' })))
        : [h('p', { class: 'hint' }, q ? 'No icon with that name. You can upload one.' : 'The icon list could not be loaded. You can upload one.')]));
    } catch { /* the field still works by name */ }
  };
  return h('div', { class: 'field icon-field' }, h('label', { for: id }, f.label),
    h('input', { id, type: 'text', value: value.startsWith('upload:') ? '' : value, placeholder: 'Search, for example plex', spellcheck: 'false', oninput: e => { clearTimeout(t); t = setTimeout(() => search(e.target.value), 200); } }),
    grid, h('div', { class: 'buttons' }, button('Upload', async () => { const v = await uploadImage(); if (v) set(v, true); }), value && button('Remove', () => set(undefined, true))));
}

const COLORS = ['#6fc3b2', '#f2c14e', '#8ab4f8', '#ff9fb2', '#c5d86d'];
function listField(f, value, set, tile) {
  const items = clone(value);
  const row = (item, i) => h('fieldset', {}, Object.entries(f.item).filter(([, d]) => d.type !== 'id').map(([k, d]) => d.type === 'secret' ? secretField(tile, d, item.id) : field(k, d, item[k] ?? d.default, v => { if (v === undefined) delete item[k]; else item[k] = v; set(clone(items)); })),
    h('div', { class: 'buttons' }, i > 0 && button('Move up', () => { items.splice(i - 1, 0, ...items.splice(i, 1)); set(items, true); }), button('Remove', () => { items.splice(i, 1); set(items, true); })));
  return h('div', { class: 'field list-field' }, h('span', { class: 'label' }, f.label), items.map(row), items.length < f.max && button('Add', () => { items.push(f.item.id ? { id: Math.random().toString(36).slice(2, 10).padEnd(8, '0'), color: COLORS[items.length % COLORS.length] } : {}); set(items, true); }));
}

function secretField(t, f, item) {
  const id = `f${++uid}`, saved = S.keys.includes(item ? `${t.id}.${item}` : t.id), what = item ? 'link' : 'key', What = item ? 'Link' : 'Key';
  const send = async value => {
    try { await flush(); S.keys = (await api('PUT', `/api/secret/${t.id}${item ? `/${item}` : ''}`, { value })).keys; refresh(t.id); toast(`${What} ${value ? 'saved' : 'removed'}`); drawPanel($('#panel')); } catch (e) { toast(e.message); }
  };
  const input = h('input', { id, type: 'password', autocomplete: 'off', placeholder: saved ? 'Saved. Type to replace' : '' });
  return h('form', { class: 'field', onsubmit: e => { e.preventDefault(); if (input.value.trim()) send(input.value.trim()); } }, h('label', { for: id }, f.label), input, h('p', { class: 'hint' }, f.hint),
    h('div', { class: 'buttons' }, h('button', {}, `Save ${what}`), saved && button(`Remove ${what}`, () => send(''))));
}

function setter(id, group) {
  return (k, v, redraw = false) => change(`${id}-${group}-${k}`, () => {
    const t = id === 'board' ? board() : tileOf(id);
    const next = { ...t[group] };
    if (v === undefined) delete next[k]; else next[k] = v;
    if (Object.keys(next).length) t[group] = next; else delete t[group];
  }, { panel: redraw });
}

// Hide options that do not apply to the current choice.
const hidden = (t, o, k) => (t.type === 'system' && o.source === 'local' && k !== 'source') || (t.type === 'app' && k === 'ping' && !o.status) || (t.type === 'calendar' && k === 'days' && o.view === 'month')
  || (t.type === 'service' && ((k === 'token' && !SERVICES[o.service].key) || (k === 'detail' && !SERVICES[o.service].detail)));
// A connected app explains its own key and details.
const worded = (t, o, k, f) => { const s = t.type === 'service' && SERVICES[o.service]; return s && k === 'token' ? { ...f, hint: s.key } : s && k === 'detail' ? { ...f, label: s.detail[0], hint: s.detail[1] } : f; };

function tilePanel(t) {
  const def = WIDGETS[t.type], o = optionsOf(t), setOpt = setter(t.id, 'options'), setLook = setter(t.id, 'style'), look = { ...boardStyle(board()), ...tileLook(t.style) };
  const others = S.config.boards.filter(b => b !== board());
  const useEverywhere = () => change('spread', () => {
    const b = board(), mine = tileOf(t.id).style ?? {};
    b.style = { ...b.style, ...mine }; for (const x of b.tiles) delete x.style;
  });
  return [
    h('div', { class: 'panel-head' }, h('h2', {}, def.name), button('Back', () => select(''))),
    field('title', { type: 'text', label: t.type === 'app' ? 'Name' : 'Heading' }, t.title ?? '', v => change(`${t.id}-title`, () => { const x = tileOf(t.id); if (v) x.title = v.slice(0, 80); else delete x.title; }, { panel: false })),
    Object.entries(def.options).filter(([k]) => !hidden(t, o, k)).map(([k, f]) => [k, worded(t, o, k, f)]).map(([k, f]) => f.type === 'secret' ? secretField(t, f) : field(k, f, o[k], (v, r) => setOpt(k, v, r || f.type === 'select' || (t.type === 'app' && k === 'status')), { tile: t })),
    h('h3', {}, 'Look'),
    Object.entries(TILE_STYLE).map(([k, f]) => field(k, f, look[k], (v, r) => setLook(k, v, r), { overridden: t.style?.[k] !== undefined })),
    h('div', { class: 'buttons' }, t.style && button('Use this look on every tile', useEverywhere), t.style && button('Clear this look', () => change('clear', () => { delete tileOf(t.id).style; }))),
    h('h3', {}, 'Tile'),
    others.length > 0 && field('board', { type: 'select', label: 'Move to board', default: '', options: { '': 'Choose a board', ...Object.fromEntries(others.map(b => [b.id, b.name])) } }, '', to => change('to-board', () => {
      const b = board(), x = tileOf(t.id), target = S.config.boards.find(z => z.id === to);
      b.tiles.splice(b.tiles.indexOf(x), 1); x.x = 0; x.y = Math.max(0, ...target.tiles.map(z => z.y + z.h)); target.tiles.push(x); S.selected = ''; })),
    h('div', { class: 'buttons' },
      button('Duplicate', () => { const { title, style, options, w, h: ht } = clone(t); const extra = { title, style, options }; for (const k in extra) if (extra[k] === undefined) delete extra[k]; const id = addTile(t.type, extra); if (w !== WIDGETS[t.type].w || ht !== WIDGETS[t.type].h) change('move', () => { const x = tileOf(id); Object.assign(x, { x: 0, y: Math.max(...board().tiles.filter(z => z !== x).map(z => z.y + z.h)), w, h: ht }); }); select(id); }),
      button('Delete tile', () => { change('delete', () => { board().tiles = board().tiles.filter(x => x.id !== t.id); S.selected = ''; }); toast(`${nameOf(t)} deleted`, { label: 'Undo', run: () => $('#undo').click() }); }, 'danger')),
  ];
}

function addTab() {
  const found = h('div', {});
  const scan = async () => {
    try {
      const list = await api('GET', '/api/discover');
      found.replaceChildren(...(list.length ? list.map(c => h('button', { type: 'button', class: 'choice', onclick: () => { addTile('app', { title: c.name, options: { url: c.url, ...(c.icon ? { icon: c.icon } : {}) } }); toast(`${c.name} added`); } }, h('b', {}, c.name), h('span', {}, c.url)))
        : [h('p', { class: 'hint' }, 'No containers with a web address were found.')]));
    } catch (e) { found.replaceChildren(h('p', { class: 'hint error' }, e.message)); }
  };
  return [Object.entries(WIDGETS).filter(([k]) => k !== 'service' && (k !== 'docker' || S.docker)).map(([k, w]) => h('button', { type: 'button', class: 'choice', onclick: () => select(addTile(k)) }, h('b', {}, w.name), h('span', {}, w.about))),
    h('h3', {}, 'Connect an app'), h('div', { class: 'apps' }, Object.entries(SERVICES).map(([k, s]) => h('button', { type: 'button', onclick: () => select(addTile('service', { title: s.name.split(',')[0], options: { service: k } })) }, h('img', { src: iconUrl(s.icon), alt: '', loading: 'lazy' }), h('span', {}, s.name.split(',')[0])))),
    S.docker && [h('h3', {}, 'From Docker'), h('p', { class: 'hint' }, 'Makes app tiles from containers that publish a port or have a tilewright.url label.'), button('Find containers', scan), found]];
}

function download(name, text, type) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

function lookTab() {
  const s = boardStyle(board()), set = setter('board', 'style');
  const applyTheme = style => change('theme', () => { const b = board(), { bgImage } = b.style ?? {}; b.style = { ...style, ...(bgImage ? { bgImage } : {}) }; if (!Object.keys(b.style).length) delete b.style; });
  return [
    h('div', { class: 'themes' }, Object.entries(THEMES).map(([n, th]) => { const x = boardStyle({ style: th }); return h('button', { type: 'button', onclick: () => applyTheme(clone(th)), vars: { '--a': x.bgColor, '--b': x.tile, '--c': x.accent } }, h('i', {}), n); })),
    Object.entries(BOARD_STYLE).filter(([k]) => (k !== 'bgDim' || s.bgImage) && (k !== 'bgPattern' || !s.bgImage)).map(([k, f]) => field(k, f, s[k], (v, r) => set(k, v, r), { overridden: board().style?.[k] !== undefined && f.type !== 'image' })),
    h('div', { class: 'buttons' },
      button('Save as theme file', () => { const { bgImage, ...st } = board().style ?? {}; download(`${board().id}.tilewright-theme.json`, JSON.stringify(st, null, 2), 'application/json'); }),
      button('Open theme file', async () => {
        const f = await pickFile('.json,application/json'); if (!f) return;
        try { if (f.size > 100_000) throw 0; const st = JSON.parse(await f.text()), errors = []; checkFields(st, BOARD_STYLE, 'theme', errors); if (errors.length) throw 0; delete st.bgImage; applyTheme(st); } catch { toast('That is not a Tilewright theme'); }
      }),
      board().tiles.some(t => t.style) && button('Clear single-tile looks', () => change('clear-all', () => { for (const t of board().tiles) delete t.style; }))),
  ];
}

function boardTab() {
  const b = board(), i = S.config.boards.indexOf(b);
  return [
    field('t', { type: 'text', label: 'Dashboard name' }, S.config.title, v => change('title', () => { S.config.title = (v ?? '').slice(0, 60); }, { panel: false })),
    field('n', { type: 'text', label: 'Board name' }, b.name, v => { if (v?.trim()) change('board-name', () => { board().name = v.slice(0, 40); }, { panel: false }); }),
    h('div', { class: 'buttons' },
      S.config.boards.length < 20 && button('Add a board', () => {
        const used = new Set(S.config.boards.flatMap(x => [x.id, ...x.tiles.map(t => t.id)])); let n = 2; while (used.has(`board-${n}`)) n++;
        change('add-board', () => { S.config.boards.push({ id: `board-${n}`, name: `Board ${n}`, ...(b.style ? { style: clone(b.style) } : {}), tiles: [] }); }); location.hash = `board-${n}`; }),
      i > 0 && button('Move left', () => change('board-order', () => { S.config.boards.splice(i - 1, 0, ...S.config.boards.splice(i, 1)); })),
      S.config.boards.length > 1 && button('Delete this board', () => { change('del-board', () => { S.config.boards.splice(i, 1); }); toast(`${b.name} deleted`, { label: 'Undo', run: () => $('#undo').click() }); }, 'danger')),
    h('h3', {}, 'Account'), button('Sign out', async () => { try { await flush(); await api('POST', '/api/logout'); location.href = '/login'; } catch (e) { toast(e.message); } }),
  ];
}

function fileTab() {
  const area = h('textarea', { spellcheck: 'false', 'aria-label': 'config.yaml', rows: 24 }), err = h('p', { class: 'error', role: 'alert' });
  let rev;
  flush().catch(() => {}).then(() => api('GET', '/api/config/text')).then(r => { area.value = r.text; rev = r.rev; }).catch(e => { err.textContent = e.message; });
  return [h('p', { class: 'hint' }, 'This is config.yaml. Everything on your boards is here except saved keys.'), area, err, h('div', { class: 'buttons' },
    button('Save file', async () => { err.textContent = ''; try { await load(await api('PUT', '/api/config/text', { text: area.value, rev })); toast('File saved'); } catch (e) { err.textContent = e.message; } }, 'primary'),
    button('Download', () => download('config.yaml', area.value, 'text/yaml')))];
}

const TABS = { add: ['Add', addTab], look: ['Look', lookTab], board: ['Board', boardTab], file: ['File', fileTab] };
export function drawPanel(el) {
  const t = selectedTile(), top = el.scrollTop, same = el.dataset.for === (t?.id ?? S.tab);
  el.dataset.for = t?.id ?? S.tab;
  el.classList.toggle('wide', !t && S.tab === 'file');
  el.replaceChildren(...(t ? tilePanel(t) : [
    h('div', { class: 'tabs' }, Object.entries(TABS).map(([k, [n]]) => h('button', { type: 'button', 'aria-pressed': String(S.tab === k), onclick: () => { S.tab = k; drawPanel(el); } }, n))), ...TABS[S.tab][1]()]).flat(3).filter(Boolean));
  if (same) el.scrollTop = top;
}
