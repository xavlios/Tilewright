import net from 'node:net';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

// A minimal self-signed certificate, so nothing needs openssl installed. Node's crypto makes the key and signature.
const der = (tag, ...parts) => {
  const body = Buffer.concat(parts), n = body.length;
  return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body]);
};
const hex = s => Buffer.from(s, 'hex');
const seq = (...p) => der(0x30, ...p);
const time = d => der(0x17, Buffer.from(`${d.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`));
const extension = (oid, value) => seq(hex(oid), der(0x04, value));
const ipBytes = ip => {
  if (net.isIPv4(ip)) return Buffer.from(ip.split('.').map(Number));
  const [head, tail] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split('::').map(s => (s ? s.split(':') : []));
  const all = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
  return hex(all.map(x => x.padStart(4, '0')).join(''));
};

export function selfSigned(hosts, days = 825) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const algorithm = seq(hex('06082a8648ce3d040302')); // ecdsa-with-SHA256
  const name = seq(der(0x31, seq(hex('0603550403'), der(0x0c, Buffer.from('Tilewright')))));
  const serial = randomBytes(16); serial[0] = (serial[0] & 0x7f) | 0x40;
  const now = Date.now();
  const body = seq(der(0xa0, der(0x02, hex('02'))), der(0x02, serial), algorithm, name,
    seq(time(new Date(now - 86400_000)), time(new Date(now + days * 86400_000))), name, publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, seq(
      extension('0603551d11', seq(...hosts.map(h => (net.isIP(h) ? der(0x87, ipBytes(h)) : der(0x82, Buffer.from(h)))))), // names and addresses
      extension('0603551d13', seq()), // not a certificate authority
      extension('0603551d25', seq(hex('06082b06010505070301')))))); // server use only
  const cert = seq(body, algorithm, der(0x03, hex('00'), sign('sha256', body, privateKey)));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` };
}
