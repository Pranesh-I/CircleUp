#!/usr/bin/env node
// The local object storage as it runs in Compose: private bucket, Media's scoped account, TLS, signed links
// through the browser's proxy, CORS, restart and secrets.
//
// Uses its own Compose project, port and volume, all removed at the end. The development project is untouched.
// Usage: node scripts/infra/verify-object-storage.mjs
// Needs: Docker and the local secrets and certificates (scripts/infra/bootstrap-secrets.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTool } from './object-storage.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const secret = name => path.join(root, 'infra/compose/secrets', name);
const project = `circleup-storage-${randomBytes(3).toString('hex')}`;
const port = await new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => resolve(p)); }); });
const publicEndpoint = `http://localhost:${port}`;
const env = { ...process.env, CIRCLEUP_STORAGE_PORT: String(port), CIRCLEUP_WEB_ORIGIN: 'http://localhost:3000', CIRCLEUP_UPLOAD_URL_SECONDS: '900' };
const compose = ['compose', '--progress', 'quiet', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'),
  '-f', path.join(root, 'infra/compose/storage-browser.yaml')];
const pass = message => console.log(`PASS: ${message}`);
function run(command, args, allowFailure = false) {
  const result = spawnSync(command, args, { cwd: root, env, encoding: 'utf8', timeout: 180_000 });
  if (!allowFailure && (result.error || result.status !== 0)) throw new Error(`${command} ${args.join(' ').slice(-200)}\n${result.stderr}${result.stdout}`);
  return `${result.stdout}${result.stderr}`.trim();
}
const docker = (...args) => run('docker', [...compose, ...args]);
const start = () => docker('up', '-d', '--wait', '--wait-timeout', '90', 'object-storage', 'object-storage-edge');
const provision = () => run(process.execPath, ['scripts/infra/provision-object-storage.mjs', '--project', project]);
const media = { 'ca.crt': secret('pki/runtime/ca.crt'), 'other-ca.crt': secret('pki/fixtures/untrusted.crt'), media_svc_storage_password: secret('media_svc_storage_password.txt') };
const check = phase => runTool('check.py', { network: `${project}_storage_net`, files: media, args: [phase], env: { PUBLIC_ENDPOINT: publicEndpoint } });
const checkFrom = (network, storageIp) => runTool('check.py', { network: `${project}_${network}`, files: media, args: ['bypass'],
  env: { PUBLIC_ENDPOINT: publicEndpoint, FROM: network, STORAGE_IP: storageIp } });
const status = async (url, options) => { const r = await fetch(url, { redirect: 'manual', ...options }); await r.arrayBuffer(); return r.status; };
/** Status and S3 error code of an upload. */
const answerTo = async (url, options) => { const r = await fetch(url, options); return `${r.status} ${/<Code>(\w+)/.exec(await r.text())?.[1] ?? ''}`.trim(); };
/** A request with exactly these bytes, which fetch would normalize or refuse. */
const raw = text => new Promise((resolve, reject) => {
  let out = '';
  const socket = net.connect(port, '127.0.0.1', () => socket.write(text));
  socket.setTimeout(10_000, () => socket.destroy(new Error('no answer')));
  socket.on('data', d => { out += d; socket.end(); }).on('error', reject).on('close', () => resolve(Number(out.split(' ')[1])));
});

try {
  start();
  provision();
  provision();
  pass('setup can be repeated');
  runTool('foreign.py', { network: `${project}_storage_net`, files: { 'ca.crt': media['ca.crt'], object_storage_password: secret('object_storage_password.txt') } });
  console.log(check('access'));

  const links = JSON.parse(check('links'));
  const { url, headers } = links.upload, body = links.photo;
  const put = (target, change = {}) => answerTo(target.url ?? target, { method: 'PUT', body, headers, ...change });
  const wrong = links.wrong;
  assert.equal(await put(wrong, { body: `${body}!` }), '403 SignatureDoesNotMatch', 'another length');
  assert.equal(await put(wrong, { body: body.toUpperCase() }), '400 XAmzContentChecksumMismatch', 'another content');
  assert.equal(await put(wrong, { headers: { ...headers, 'content-type': 'text/html' } }), '403 SignatureDoesNotMatch', 'another type');
  assert.equal(await put(wrong, { headers: { 'content-type': headers['content-type'] } }), '400 AccessDenied', 'without the checksum');
  assert.equal(await put(wrong.url.replace('wrong.jpg', 'other.jpg')), '403 SignatureDoesNotMatch', 'another name');
  assert.equal(await status(links.wrongDownload), 404, 'a refused upload must store nothing');
  assert.equal(await put(url), '200');
  assert.equal(await put(url), '412 PreconditionFailed', 'a second upload must not replace the photo');
  pass('an upload link stores exactly the announced photo once; another length, content, type, name or a second upload refused');

  const answer = await fetch(links.download);
  assert.deepEqual([answer.status, await answer.text()], [200, body]);
  assert.equal(await put(links.lateUpload, { headers: {} }), '200');
  const cases = {
    'expired': links.expired, 'signed for more than 60 seconds': links.long, 'another bucket': links.foreign,
    'another name': links.download.replace('photo.jpg', 'late.jpg'), 'another expiry': links.download.replace('Expires=60', 'Expires=59'),
    'changed signature': links.download.replace(/.$/, c => (c === '0' ? '1' : '0')), 'no signature': links.download.split('?')[0],
  };
  for (const [name, link] of Object.entries(cases)) {
    assert.notEqual(link, links.download, name);
    assert.equal(await status(link), 403, name);
  }
  assert.equal(await put(links.download, { headers: {} }), '403 SignatureDoesNotMatch', 'a download link must not upload');
  assert.equal(await status(links.download, { method: 'DELETE' }), 403, 'a download link must not delete');
  assert.equal(await put(links.expiredUpload, { headers: {} }), '403 AccessDenied', 'an upload link after 15 minutes');
  assert.equal(await put(links.longUpload, { headers: {} }), '403', 'an upload link signed for more than 15 minutes');
  pass('download links live at most 60 seconds and upload links 15 minutes; expired, longer, changed, foreign and unsigned links refused');

  const signed = '?X-Amz-Expires=60&X-Amz-Signature=0', get = target => raw(`GET ${target} HTTP/1.1\r\nHost: localhost:${port}\r\n\r\n`);
  for (const target of ['/', '/minio/health/live', `/minio/admin/v3/info${signed}`, `/circleup-media${signed}`, `/circleup-media/${signed}`,
    `/circleup-media/../minio/admin/v3/info${signed}`, `/circleup-media/%2e%2e/minio/admin/v3/info${signed}`, `/circleup-media/..%2fminio/admin${signed}`,
    `//minio/admin/v3/info${signed}`, `http://localhost:${port}/minio/admin/v3/info${signed}`]) assert.equal(await get(target), 403, target);
  const send = lines => raw(`PUT /circleup-media/big.jpg${signed} HTTP/1.1\r\nHost: localhost:${port}\r\n${lines}\r\n\r\n`);
  assert.equal(await send('Content-Length: 10000001'), 413);
  assert.equal(await send('Transfer-Encoding: chunked'), 411);
  assert.equal(await raw(`POST /circleup-media/x.jpg${signed} HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Length: 0\r\n\r\n`), 403);
  pass('the proxy passes signed object requests only: administration, listing, tricky paths, other methods and more than 10,000,000 bytes refused');

  const preflight = origin => fetch(url, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type,if-none-match,x-amz-checksum-sha256' } });
  assert.equal((await preflight('http://localhost:3000')).headers.get('access-control-allow-origin'), 'http://localhost:3000');
  assert.equal((await preflight('http://evil.example')).headers.get('access-control-allow-origin'), null);
  pass('browsers may use links from the web app only');

  const ids = docker('ps', '-q').split(/\s+/), details = JSON.parse(run('docker', ['inspect', ...ids]));
  const [storage, edge] = ['object-storage', 'object-storage-edge'].map(name => details.find(d => d.Config.Labels['com.docker.compose.service'] === name));
  assert.deepEqual(Object.keys(storage.NetworkSettings.Networks), [`${project}_storage_net`]);
  assert.ok(!Object.values(storage.NetworkSettings.Ports ?? {}).some(p => p?.length), 'object storage must not publish a port');
  assert.deepEqual(Object.keys(edge.NetworkSettings.Networks).sort(), [`${project}_media_net`, `${project}_storage_net`]);
  assert.deepEqual(Object.values(edge.NetworkSettings.Ports).flat().filter(Boolean), [{ HostIp: '127.0.0.1', HostPort: String(port) }]);
  assert.ok(details.every(d => d.HostConfig.ReadonlyRootfs));
  const process1 = docker('exec', '-T', 'object-storage', 'cat', '/proc/1/status');
  assert.match(process1, /^Uid:\s+65532\s+65532\s+65532\s+65532$/m);
  assert.match(process1, /^CapEff:\s+0+$/m);
  const evidence = JSON.stringify(details) + docker('logs', '--no-color');
  for (const name of ['object_storage', 'media_svc_storage']) assert.ok(!evidence.includes(fs.readFileSync(secret(`${name}_password.txt`), 'utf8')), `${name}: password in logs or settings`);
  assert.doesNotMatch(evidence, /PRIVATE KEY|X-Amz-Signature=[0-9a-f]{64}/);
  pass('storage runs without privileges or published port; the proxy listens on 127.0.0.1 only; no password, key or signed link in logs or settings');

  const storageIp = Object.values(storage.NetworkSettings.Networks)[0].IPAddress;
  assert.match(storageIp, /^\d+\./);
  checkFrom('storage_net', storageIp);
  checkFrom('media_net', storageIp);
  pass('an expired upload link fails at storage itself too, so avoiding the proxy does not help; storage is unreachable from the network of the proxy\'s port');

  env.CIRCLEUP_UPLOAD_URL_SECONDS = '300';
  docker('up', '-d', '--force-recreate', 'object-storage-edge');
  let short;
  for (let i = 0; i < 40 && !short; i++) {
    short = await put(links.lateUpload, { headers: {} }).catch(() => '');
    if (!short) await new Promise(resolve => { setTimeout(resolve, 250); });
  }
  assert.equal(short, '403', 'signed for 900 seconds, 300 allowed');
  assert.equal(await put(JSON.parse(check('links')).shortUpload, { headers: {} }), '200');
  pass('the lifetime of upload links can be configured');

  docker('up', '-d', '--force-recreate', '--wait', '--wait-timeout', '90', 'object-storage');
  let again = 0;
  for (let i = 0; i < 40 && again !== 200; i++) {
    again = await status(JSON.parse(check('links')).download).catch(() => 0);
    if (again !== 200) await new Promise(resolve => { setTimeout(resolve, 500); });
  }
  assert.equal(again, 200);
  pass('photos survive a new container, and the proxy finds it again');
} catch (error) {
  console.log(run('docker', [...compose, 'logs', '--no-color', '--tail', '25'], true).slice(-4000));
  throw error;
} finally {
  run('docker', [...compose, '--profile', '*', 'down', '-v', '--timeout', '5'], true);
  pass(`isolated project ${project} and its volume removed`);
}
