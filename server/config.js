import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parse, parseDocument, stringify, isMap, isSeq, isScalar } from 'yaml';
import { validate } from '../shared/schema.js';

const starter = docker => `# Tilewright dashboard. Edit here or in the browser; comments are kept.
version: 1
title: Tilewright
boards:
  - id: home
    name: Home
    tiles:
      - { id: clock, type: clock, x: 0, y: 0, w: 3, h: 2 }
      - { id: system, type: system, title: System, x: 3, y: 0, w: 5, h: 2 }
      - { id: search, type: search, x: 0, y: 2, w: 8, h: 1 }
${docker ? '      - { id: docker, type: docker, title: Docker, x: 8, y: 0, w: 4, h: 4 }\n' : ''}`;

export function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  // Commands run as root must not lock the service's own user out of its files.
  if (process.getuid?.() === 0) { const { uid, gid } = fs.statSync(path.dirname(file)); fs.chownSync(tmp, uid, gid); }
  fs.renameSync(tmp, file);
}
export const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

// Update a parsed YAML tree in place so comments and formatting survive a browser save.
function merge(doc, node, value) {
  if (isMap(node) && value && typeof value === 'object' && !Array.isArray(value)) {
    for (const pair of [...node.items]) if (!Object.hasOwn(value, String(pair.key?.value ?? pair.key))) node.delete(pair.key);
    for (const [k, v] of Object.entries(value)) {
      const old = node.get(k, true);
      const next = old ? merge(doc, old, v) : doc.createNode(v);
      if (next !== old) node.set(k, next);
    }
    return node;
  }
  if (isSeq(node) && Array.isArray(value)) {
    const old = [...node.items];
    const byId = new Map(old.filter(n => isMap(n) && n.get('id')).map(n => [n.get('id'), n]));
    node.items = value.map((v, i) => {
      const match = v?.id ? byId.get(v.id) : old[i];
      return match ? merge(doc, match, v) : doc.createNode(v);
    });
    return node;
  }
  if (isScalar(node) && (value === null || typeof value !== 'object')) {
    if (node.value !== value) node.value = value;
    return node;
  }
  return doc.createNode(value);
}

export class ConfigStore {
  constructor(dir, docker = false) {
    this.file = path.join(dir, 'config.yaml');
    this.backups = path.join(dir, 'backups');
    fs.mkdirSync(this.backups, { recursive: true });
    if (!fs.existsSync(this.file)) writeAtomic(this.file, starter(docker));
  }

  // Re-reads the file each time it changes on disk, and keeps the last good version if a hand edit is broken.
  read() {
    let text;
    try { text = fs.readFileSync(this.file, 'utf8'); }
    catch (e) { return { config: this.config ?? null, rev: 'missing', error: `config.yaml could not be read (${e.code})`, text: '' }; }
    if (text !== this.text) {
      this.text = text;
      this.rev = createHash('sha256').update(text).digest('hex').slice(0, 16);
      try { this.config = this.check(text); this.error = null; } catch (e) { this.error = e.message; }
    }
    return { config: this.config ?? null, rev: this.rev, error: this.error, text };
  }

  check(text) {
    let value;
    try { value = parse(text); } catch (e) { throw fail(400, `config.yaml: ${e.message.split('\n')[0]}`); }
    const errors = validate(value);
    if (errors.length) throw fail(400, errors.slice(0, 5).join('. '));
    return value;
  }

  save(config, rev) {
    const now = this.read();
    if (rev !== now.rev) throw fail(409, 'The config file changed somewhere else');
    if (now.error) throw fail(409, 'config.yaml has an error. Fix it under File first');
    const errors = validate(config);
    if (errors.length) throw fail(400, errors.slice(0, 5).join('. '));
    let out;
    try {
      const doc = parseDocument(now.text);
      doc.contents = merge(doc, doc.contents, config);
      out = doc.toString({ lineWidth: 0 });
      if (!isDeepStrictEqual(parse(out), config)) out = null; // e.g. anchors shared between tiles
    } catch { out = null; }
    return this.write(out ?? stringify(config));
  }

  saveText(text, rev) {
    if (rev !== this.read().rev) throw fail(409, 'The config file changed somewhere else');
    this.check(text);
    return this.write(text);
  }

  write(text) {
    this.backup();
    writeAtomic(this.file, text);
    return this.read();
  }

  backup() {
    const list = fs.readdirSync(this.backups).filter(f => /^\d+\.yaml$/.test(f)).sort();
    if (list.length && Date.now() - parseInt(list.at(-1)) < 10 * 60_000) return;
    fs.copyFileSync(this.file, path.join(this.backups, `${Date.now()}.yaml`));
    for (const f of list.slice(0, -19)) fs.unlinkSync(path.join(this.backups, f));
  }

  tile(id) {
    for (const b of this.read().config?.boards ?? []) for (const t of b.tiles) if (t.id === id) return t;
  }
}
