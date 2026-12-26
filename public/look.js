import { BOARD_STYLE, defaults } from '/shared/schema.js';

const base = defaults(BOARD_STYLE);
export const boardStyle = b => ({ ...base, ...b.style });

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const light = hex => { const [r, g, b] = rgb(hex); return r * 0.299 + g * 0.587 + b * 0.114 > 140; };
const shade = (hex, t) => { const to = light(hex) ? 0 : 255; return `#${rgb(hex).map(c => Math.round(c + (to - c) * t).toString(16).padStart(2, '0')).join('')}`; };

// The background is laid tile by tile in close tones of the board color, like glazed slate.
function pattern(kind, color) {
  const tone = i => shade(color, [0, 0.035, 0.015, 0.055, 0.025][i % 5]), line = shade(color, 0.085);
  let w, h, s = '';
  if (kind === 'scales') {
    w = 200; h = 80;
    for (let row = 4; row >= -1; row--) for (let c = -1; c <= 5; c++) {
      const odd = Math.abs(row % 2), i = ((c + 5) % 5) + (Math.abs(row + 4) % 4) * 2;
      s += `<circle cx="${c * 40 + (odd ? 20 : 0)}" cy="${row * 20}" r="20" fill="${tone(i)}" stroke="${line}"/>`;
    }
  } else if (kind === 'brick') {
    w = 240; h = 96;
    for (let row = 0; row < 4; row++) for (let c = -1; c < 4; c++) s += `<rect x="${c * 80 + (row % 2 ? 40 : 0)}" y="${row * 24}" width="80" height="24" fill="${tone(((c + 3) % 3) + row)}" stroke="${line}"/>`;
  } else if (kind === 'hex') {
    w = 156; h = 90;
    for (let row = -1; row < 3; row++) for (let c = -1; c < 4; c++) {
      const x = c * 52 + (row % 2 ? 26 : 0), y = row * 45;
      s += `<path d="M${x} ${y - 30}l26 15v30l-26 15l-26-15v-30z" fill="${tone(((c + 3) % 3) + (row + 2) % 2)}" stroke="${line}"/>`;
    }
  } else return 'none';
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${s}</svg>`)}")`;
}

// A tile with its own color gets readable text unless one was chosen for it.
export const tileLook = s => (s?.tile && !s.text ? { ...s, text: light(s.tile) ? '#1c2733' : '#edf1f7' } : s ?? {});

export function tileVars(s) {
  const v = {};
  const put = (k, name, unit = '') => { if (s[k] !== undefined) v[name] = s[k] + unit; };
  put('tile', '--tile'); put('accent', '--accent'); put('text', '--text'); put('opacity', '--opacity', '%'); put('blur', '--blur', 'px');
  put('radius', '--radius', 'px'); put('border', '--border', 'px');
  if (s.textSize !== undefined) v['--text-size'] = s.textSize / 100;
  if (s.iconSize !== undefined) v['--icon-size'] = s.iconSize / 100;
  if (s.align !== undefined) { v['--align'] = s.align; v['--justify'] = s.align === 'left' ? 'flex-start' : 'center'; }
  return v;
}

export function paintBoard(board) {
  const s = boardStyle(board), root = document.documentElement;
  const img = s.bgImage ? `linear-gradient(rgb(0 0 0 / ${s.bgDim}%), rgb(0 0 0 / ${s.bgDim}%)), url("/uploads/${s.bgImage.slice(7)}")` : pattern(s.bgPattern, s.bgColor);
  const vars = { ...tileVars(s), '--bg': s.bgColor, '--bg-image': img, '--bg-size': s.bgImage ? 'cover' : 'auto' };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.style.colorScheme = light(s.bgColor) ? 'light' : 'dark';
  return s;
}

export const THEMES = {
  Slate: {},
  Harbor: { bgColor: '#0f2a3a', bgPattern: 'hex', tile: '#1c4257', accent: '#f2c14e', text: '#eef6fa', radius: 10 },
  Moss: { bgColor: '#1d2b22', bgPattern: 'brick', tile: '#33483a', accent: '#c5d86d', text: '#f1f5ec', radius: 6 },
  Plum: { bgColor: '#2a1c35', bgPattern: 'scales', tile: '#46305a', accent: '#ff9fb2', text: '#f8f0fb', radius: 24 },
  Porcelain: { bgColor: '#dde5ec', bgPattern: 'scales', tile: '#ffffff', accent: '#1f6fa8', text: '#1c2733', opacity: 88 },
  Flat: { bgColor: '#20262e', bgPattern: 'none', tile: '#2d3540', accent: '#8ab4f8', text: '#f0f3f6', opacity: 100, blur: 0, border: 0, radius: 8 },
};
