// Builds one self-contained program for the system this runs on, then packs it for download.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { inject } from 'postject';
import { FILES } from './server/assets.js';

const os = { win32: 'windows', linux: 'linux' }[process.platform];
if (!os) throw new Error('Only Windows and Linux builds are supported.');
const out = 'dist/tilewright', exe = path.join(out, os === 'windows' ? 'Tilewright.exe' : 'tilewright');
fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const { metafile } = await build({ entryPoints: ['server/index.js'], bundle: true, platform: 'node', format: 'cjs', target: 'node22', outfile: 'dist/app.cjs', metafile: true,
  logOverride: { 'empty-import-meta': 'silent' } }); // assets.js only uses import.meta when not packaged
fs.writeFileSync('dist/sea.json', JSON.stringify({ main: 'dist/app.cjs', output: 'dist/app.blob', disableExperimentalSEAWarning: true, assets: Object.fromEntries(Object.values(FILES).map(f => [f, f])) }));
execFileSync(process.execPath, ['--experimental-sea-config', 'dist/sea.json'], { stdio: 'inherit' });
fs.copyFileSync(process.execPath, exe);
fs.chmodSync(exe, 0o755);
await inject(exe, 'NODE_SEA_BLOB', fs.readFileSync('dist/app.blob'), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' });

// License texts for everything inside the program.
const packages = [...new Set(Object.keys(metafile.inputs).map(f => /^node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(f)?.[1]).filter(Boolean)), 'gridstack'].sort();
const license = dir => { const f = fs.readdirSync(dir).find(n => /^licen[cs]e/i.test(n)); return f ? fs.readFileSync(path.join(dir, f), 'utf8') : 'See the package page on npmjs.com.'; };
const node = path.dirname(process.execPath);
fs.writeFileSync(path.join(out, 'LICENSES.txt'), [`Node.js\n\n${license(os === 'windows' ? node : path.join(node, '..'))}`, `Schibsted Grotesk\n\n${fs.readFileSync('public/font-license.txt', 'utf8')}`,
  ...packages.map(p => `${p}\n\n${license(path.join('node_modules', p))}`)].join(`\n\n${'='.repeat(70)}\n\n`));
fs.copyFileSync('README.md', path.join(out, 'README.md'));
if (os === 'linux') for (const f of ['install.sh', 'tilewright.service']) fs.copyFileSync(path.join('packaging', f), path.join(out, f));

const name = `Tilewright-${os}-${process.arch}`;
if (os === 'windows') execFileSync('7z', ['a', '-bso0', `${name}.zip`, 'tilewright'], { cwd: 'dist', stdio: 'inherit' });
else execFileSync('tar', ['czf', `${name}.tar.gz`, 'tilewright'], { cwd: 'dist', stdio: 'inherit' });
for (const f of ['tilewright', 'app.cjs', 'app.blob', 'sea.json']) fs.rmSync(path.join('dist', f), { recursive: true });
console.log(fs.readdirSync('dist').join('\n'));
