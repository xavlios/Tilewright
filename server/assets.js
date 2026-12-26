import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as sea from 'node:sea';

// Every file the browser may fetch. The build packs exactly this list into the executable.
export const FILES = {
  '/': 'public/index.html', '/login': 'public/login.html',
  ...Object.fromEntries(['app.css', 'dom.js', 'editor.js', 'font.woff2', 'login.js', 'logo.svg', 'look.js', 'main.js', 'tiles.js', 'weather.svg'].map(f => [`/assets/${f}`, `public/${f}`])),
  '/shared/schema.js': 'shared/schema.js',
  '/vendor/gridstack-all.js': 'node_modules/gridstack/dist/gridstack-all.js',
  '/vendor/gridstack.css': 'node_modules/gridstack/dist/gridstack.css',
};
export const packaged = sea.isSea();
const load = f => (packaged ? Buffer.from(sea.getAsset(f)) : fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', f)));

export const serve = url => { const body = load(FILES[url]), type = path.extname(FILES[url]); return (req, res) => res.type(type).send(body); };
