import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { writeAtomic, fail } from './config.js';

const derive = promisify(scrypt);
let queue = Promise.resolve();
// One at a time: each run uses 128 MB, so parallel logins could exhaust a small VM.
const kdf = (...a) => { const run = queue.then(() => derive(...a)); queue = run.catch(() => {}); return run; };
const COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const sha = s => createHash('sha256').update(s).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const SESSION_MS = 14 * 86400_000;

// Read from disk every time so the reset command works while the server is running.
export class Auth {
  constructor(dir) { this.file = path.join(dir, 'auth.json'); }
  load() {
    if (!fs.existsSync(this.file)) return { sessions: [] };
    return JSON.parse(fs.readFileSync(this.file, 'utf8')); // a damaged file must stop logins, not reopen setup
  }
  store(a) { writeAtomic(this.file, JSON.stringify(a)); }

  get ready() { return !!this.load().hash; }

  newCode(ms) {
    const code = Array.from({ length: 12 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join('');
    this.store({ ...this.load(), code: { hash: sha(code), exp: Date.now() + ms } });
    return code.replace(/(.{4})(?=.)/g, '$1-');
  }

  codeOk(code) {
    const c = this.load().code;
    return !!c && Date.now() < c.exp && same(sha(String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')), c.hash);
  }

  async setPassword(code, password) {
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) throw fail(400, 'Use a password of 10 to 200 characters');
    if (!this.codeOk(code)) throw fail(403, 'That code is wrong or has expired');
    const salt = randomBytes(16).toString('hex');
    const hash = (await kdf(password, salt, 64, COST)).toString('hex');
    if (!this.codeOk(code)) throw fail(403, 'That code has already been used');
    this.store({ salt, hash, sessions: [] }); // clears the code and signs out every device
  }

  async login(password) {
    const a = this.load();
    if (!a.hash || typeof password !== 'string' || password.length > 200) return null;
    const hash = (await kdf(password, a.salt, 64, COST)).toString('hex');
    if (!same(hash, a.hash)) return null;
    const token = randomBytes(32).toString('base64url');
    const cur = this.load();
    if (cur.hash !== a.hash) return null;
    cur.sessions = [...cur.sessions.filter(s => s.exp > Date.now()).slice(-19), { hash: sha(token), exp: Date.now() + SESSION_MS }];
    this.store(cur);
    return token;
  }

  session(token) {
    if (!token) return false;
    const h = sha(token);
    return this.load().sessions.some(s => s.exp > Date.now() && same(s.hash, h));
  }

  logout(token) {
    const a = this.load();
    a.sessions = a.sessions.filter(s => s.hash !== sha(token));
    this.store(a);
  }
}

// Keys for Plex, Proxmox and so on. Each is tied to the address it was entered for, so editing a tile's address cannot send it elsewhere.
export class Secrets {
  constructor(dir) { this.file = path.join(dir, 'secrets.json'); }
  load() { return fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {}; }
  set(id, value, url) {
    const all = this.load();
    if (value) all[id] = { value, origin: new URL(url).origin }; else delete all[id];
    writeAtomic(this.file, JSON.stringify(all));
  }
  get(id, url) {
    const all = this.load();
    const s = Object.hasOwn(all, id) ? all[id] : null;
    if (!s) return '';
    if (new URL(url).origin !== s.origin) throw fail(400, 'The address changed, so enter the key again');
    return s.value;
  }
  // Calendar links are secret themselves, so the saved value is the address.
  link(id) { const all = this.load(); return Object.hasOwn(all, id) ? all[id].value : ''; }
  prune(ids) {
    const all = this.load();
    const kept = Object.fromEntries(Object.entries(all).filter(([k]) => ids.has(k.split('.')[0])));
    if (Object.keys(kept).length !== Object.keys(all).length) writeAtomic(this.file, JSON.stringify(kept));
  }
}
