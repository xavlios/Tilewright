import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { createApp } from './app.js';
import { Auth } from './auth.js';

const env = process.env;
const stop = m => { console.error(`Tilewright: ${m}`); process.exit(1); };
const port = (name, def) => { const n = Number(env[name] || def); if (!Number.isInteger(n) || n < 1 || n > 65535) stop(`${name} must be a port number`); return n; };
const dataDir = path.resolve(env.TILEWRIGHT_DATA || 'data');
fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });

if (process.argv[2] === 'reset-password') {
  console.log(`\nReset code: ${new Auth(dataDir).newCode(15 * 60_000)}\nOpen /login?reset within 15 minutes and enter it.\n`);
  process.exit(0);
}

const httpsPort = port('TILEWRIGHT_HTTPS_PORT', 7443), httpPort = port('TILEWRIGHT_HTTP_PORT', 7080);
const proxy = env.TILEWRIGHT_PROXY || '', dockerApi = env.TILEWRIGHT_DOCKER_API || '';
if (dockerApi && !/^https?:\/\//.test(dockerApi)) stop('TILEWRIGHT_DOCKER_API must start with http://');
for (const p of proxy.split(',').filter(Boolean)) if (!net.isIP(p.trim().split('/')[0])) stop('TILEWRIGHT_PROXY must be the IP address of your reverse proxy');

const { app, auth } = createApp({ dataDir, dockerApi, proxy, hsts: env.TILEWRIGHT_HSTS === '1' });
if (!auth.ready) console.log(`\n  First run. Setup code: ${auth.newCode(24 * 3600_000)}\n  Open Tilewright and use it to choose a password. It works for 24 hours.\n`);

function certificate() {
  const dir = path.join(dataDir, 'tls'), key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const hosts = (env.TILEWRIGHT_HOSTS || os.hostname()).split(',').map(h => h.trim()).filter(Boolean).concat('localhost', '127.0.0.1');
    if (hosts.some(h => !/^[\w.:-]+$/.test(h))) stop('TILEWRIGHT_HOSTS must be names or IP addresses separated by commas');
    try {
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '825', '-keyout', key, '-out', cert, '-subj', '/CN=Tilewright',
        '-addext', `subjectAltName=${[...new Set(hosts)].map(h => `${net.isIP(h) ? 'IP' : 'DNS'}:${h}`).join(',')}`], { stdio: 'pipe' });
      fs.chmodSync(key, 0o600);
    } catch (e) { stop(`could not make a certificate (${e.code || e.stderr}). Install openssl, or put key.pem and cert.pem in ${dir}`); }
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), minVersion: 'TLSv1.2' };
}

const servers = [];
if (proxy) servers.push(http.createServer(app).listen(httpPort, () => console.log(`Tilewright is behind your proxy on port ${httpPort}`)));
else {
  servers.push(https.createServer(certificate(), app).listen(httpsPort, () => console.log(`Tilewright: https://localhost:${httpsPort}`)));
  const publicPort = port('TILEWRIGHT_PUBLIC_HTTPS_PORT', httpsPort);
  servers.push(http.createServer((req, res) => {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (!/^([\w.-]+|\[[\da-f:]+\])$/i.test(host)) return res.writeHead(400).end();
    res.writeHead(308, { location: `https://${host}${publicPort === 443 ? '' : `:${publicPort}`}${req.url.startsWith('/') ? req.url : '/'}` }).end();
  }).listen(httpPort));
}
for (const s of servers) s.on('error', e => stop(`port problem: ${e.message}`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { for (const s of servers) { s.close(); s.closeAllConnections(); } process.exit(0); });
