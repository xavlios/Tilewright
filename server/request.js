import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { fail } from './config.js';

// Link-local addresses hold cloud metadata services and are never a real dashboard target.
const blocked = new net.BlockList();
blocked.addSubnet('169.254.0.0', 16, 'ipv4');
blocked.addSubnet('fe80::', 10, 'ipv6');
const isBlocked = ip => blocked.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');

function lookup(host, opts, cb) {
  dns.lookup(host, opts, (err, addr, family) => {
    if (err) return cb(err);
    const list = Array.isArray(addr) ? addr.map(a => a.address) : [addr];
    if (list.some(isBlocked)) return cb(Object.assign(new Error('blocked'), { code: 'EBLOCKED' }));
    cb(null, addr, family);
  });
}

const REASONS = {
  ECONNREFUSED: 'Nothing is answering at that address', ENOTFOUND: 'That name could not be found', EAI_AGAIN: 'That name could not be found',
  EHOSTUNREACH: 'That machine cannot be reached', ENETUNREACH: 'That machine cannot be reached', ETIMEDOUT: 'It took too long to answer',
  ECONNRESET: 'The connection was dropped', EBLOCKED: 'That address is not allowed',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'Self-signed certificate. Allow it in the tile settings', SELF_SIGNED_CERT_IN_CHAIN: 'Self-signed certificate. Allow it in the tile settings',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'The certificate could not be verified. Allow it in the tile settings',
  ERR_TLS_CERT_ALTNAME_INVALID: 'The certificate is for a different name. Allow it in the tile settings',
};

// Redirects are returned, not followed, so a key is never forwarded to another host.
export function request(url, { headers = {}, insecure = false, timeout = 6000, max = 3_000_000, headOnly = false, method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!/^https?:$/.test(u.protocol) || (net.isIP(host) && isBlocked(host))) return reject(fail(400, REASONS.EBLOCKED));
    const started = performance.now();
    const bad = e => { clearTimeout(timer); reject(e.expose ? e : fail(502, REASONS[e.code] ?? 'The request failed')); };
    let req;
    const timer = setTimeout(() => req.destroy(Object.assign(new Error(), { code: 'ETIMEDOUT' })), timeout);
    try {
      req = (u.protocol === 'https:' ? https : http).request(u, { method, lookup, headers: { 'user-agent': 'Tilewright', ...headers }, rejectUnauthorized: !insecure }, res => {
        const ms = Math.round(performance.now() - started);
        if (headOnly) { clearTimeout(timer); res.destroy(); return resolve({ status: res.statusCode, ms }); }
        const chunks = []; let size = 0;
        res.on('data', c => { size += c.length; if (size > max) res.destroy(fail(502, 'The answer was too large')); else chunks.push(c); });
        res.on('error', bad);
        res.on('end', () => { clearTimeout(timer); resolve({ status: res.statusCode, ms, location: res.headers.location, headers: res.headers, body: Buffer.concat(chunks) }); });
      });
      req.on('error', bad);
      req.end(body);
    } catch { bad(fail(400, 'The key contains characters that cannot be sent')); }
  });
}

export async function getText(url, opts, hops = 3) {
  const r = await request(url, opts);
  if (r.status >= 300 && r.status < 400 && r.location && hops) return getText(new URL(r.location, url).href, opts, hops - 1); // every hop is checked again
  if (r.status !== 200) throw fail(502, `It answered with an error (${r.status})`);
  return r.body.toString();
}

export async function getJson(url, opts) {
  const r = await request(url, { ...opts, headers: { accept: 'application/json', ...opts?.headers } });
  if (r.status === 401 || r.status === 403) throw Object.assign(fail(502, 'The key was refused. Correct it in the tile settings'), { refused: true });
  if (r.status >= 300 && r.status < 400) throw fail(502, `It sends visitors to another address (${r.status}). Use that address instead`);
  if (r.status >= 300) throw fail(502, `It answered with an error (${r.status})`);
  try { return JSON.parse(r.body); } catch { throw fail(502, 'The answer was not JSON'); }
}
