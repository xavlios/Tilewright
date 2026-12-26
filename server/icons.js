import fs from 'node:fs';
import path from 'node:path';
import { request } from './request.js';
import { ICON } from '../shared/schema.js';

const SOURCE = 'https://raw.githubusercontent.com/homarr-labs/dashboard-icons/main';

// App logos are fetched once by the server and kept, so browsers never contact a third party.
export class Icons {
  constructor(dir) { this.dir = path.join(dir, 'icons'); fs.mkdirSync(this.dir, { recursive: true }); this.names = new Map(); this.retry = 0; }

  async list() {
    if (this.names.size || Date.now() < this.retry) return this.names;
    const file = path.join(this.dir, 'list.json');
    const fresh = fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 7 * 86400_000;
    try {
      let json = fresh ? fs.readFileSync(file, 'utf8') : null;
      if (!json) {
        const r = await request(`${SOURCE}/tree.json`, { timeout: 10_000 });
        if (r.status !== 200) throw new Error();
        json = r.body.toString();
      }
      const tree = JSON.parse(json);
      for (const ext of ['png', 'svg']) for (const f of tree[ext] ?? []) { const n = f.slice(0, -4); if (ICON.test(n)) this.names.set(n, ext); }
      if (!fresh) fs.writeFileSync(file, json);
    } catch {
      this.retry = Date.now() + 60_000;
      try { const t = JSON.parse(fs.readFileSync(file, 'utf8')); for (const ext of ['png', 'svg']) for (const f of t[ext] ?? []) this.names.set(f.slice(0, -4), ext); } catch { /* offline with no saved list */ }
    }
    return this.names;
  }

  async file(name) {
    if (!ICON.test(name)) return null;
    for (const ext of ['svg', 'png']) { const f = path.join(this.dir, `${name}.${ext}`); if (fs.existsSync(f)) return f; }
    const ext = (await this.list()).get(name);
    if (!ext) return null;
    const r = await request(`${SOURCE}/${ext}/${name}.${ext}`).catch(() => null);
    if (r?.status !== 200) return null;
    const f = path.join(this.dir, `${name}.${ext}`);
    fs.writeFileSync(f, r.body);
    return f;
  }
}
