#!/usr/bin/env node
// CU-053: PostgreSQL and Redis on their real servers: TLS, who may do what, full memory, a killed server,
// and moving existing volumes to TLS and back.
//
// Uses its own Compose project with its own volumes, all removed at the end. The development project is
// untouched. Usage: node scripts/infra/verify-private-data.mjs [--no-build]
// Needs: Docker and the local secrets and certificates (scripts/infra/bootstrap-secrets.mjs).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const project = `circleup-data-${randomBytes(3).toString('hex')}`;
const user = process.getuid ? [process.getuid(), process.getgid()] : [10001, 10001];
const env = { ...process.env, CIRCLEUP_SERVICE_UID: String(user[0]), CIRCLEUP_SERVICE_GID: String(user[1]) };
const files = fs.mkdtempSync(path.join(os.tmpdir(), 'circleup-data-'));
const checks = fs.readFileSync(path.join(root, 'scripts/infra/check-private-data.py'), 'utf8');
const pass = message => console.log(`PASS: ${message}`);
const override = (name, services) => {
  fs.writeFileSync(path.join(files, name), JSON.stringify({ services }));
  return ['-f', path.join(files, name)];
};
// Its own image tag: the development stack may be running circleup/location-svc:dev.
const image = { image: 'circleup-e2e/location-svc:test' };
const untrusted = path.join(root, 'infra/compose/secrets/pki/fixtures/untrusted.crt').replaceAll('\\', '/');
const client = { ...image, volumes: [`${untrusted}:/run/secrets/other-ca.crt:ro`] };
const now = ['compose', '--progress', 'quiet', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'),
  ...override('images.json', { 'location-svc': client, 'location-worker': client, 'location-svc-migrate': image })];
// How both servers ran before CU-053: no TLS, and the access rules inside the volume.
const before = [...now, ...override('before.json', {
  postgres: { entrypoint: ['docker-entrypoint.sh', 'postgres'] },
  redis: { entrypoint: ['docker-entrypoint.sh', 'redis-server', '--appendonly', 'yes'], healthcheck: { test: ['CMD', 'redis-cli', 'ping'] } },
})];

function run(command, args, { input, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('error', reject);
    child.on('close', status => (status === 0 || allowFailure ? resolve(out.trim())
      : reject(new Error(`${command} ${args.join(' ').slice(-300)}\n${out}`))));
    child.stdin.end(input);
  });
}
const docker = (...args) => run('docker', [...now, ...args]);
const start = compose => run('docker', [...compose, 'up', '-d', '--wait', '--wait-timeout', '120', 'postgres', 'redis']);
async function phase(service, name) {
  const out = await run('docker', [...now, '--profile', '*', 'run', '--rm', '-T', '--no-deps', '--entrypoint', 'python', service, '-', name], { input: checks });
  if (out) console.log(out);
}
const sql = (text, database = 'postgres') => run('docker', [...now, 'exec', '-T', 'postgres', 'sh', '-c',
  `PGPASSWORD="$(cat /run/secrets/postgres_password)" exec psql -X -q -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U circleup_admin -d ${database}`], { input: text });
/** redis-cli inside the container, as the administrator. */
const redis = (...args) => docker('exec', '-T', 'redis', 'sh', '-c',
  'REDISCLI_AUTH="$(cat /run/secrets/redis_password)" exec redis-cli --no-auth-warning --user circleup_bootstrap --tls --cacert /run/secrets/redis_ca_cert --sni redis -h 127.0.0.1 "$@"', 'sh', ...args);
/** How often a text is in the AOF files. grep stops at zero bytes, so they are turned into lines first. */
const inFile = text => docker('exec', '-T', 'redis', 'sh', '-c', `cat /data/appendonlydir/* | tr -c 'a-zA-Z0-9-' '\\n' | grep -c ${text} || true`);

try {
  if (!process.argv.includes('--no-build')) await docker('--profile', 'services', 'build', '-q', 'location-svc');

  await start(before);
  await sql("CREATE TABLE cu053_kept (v text); INSERT INTO cu053_kept VALUES ('synthetic');");
  await run('docker', [...before, 'exec', '-T', 'redis', 'redis-cli', 'SET', 'cu053:kept', 'synthetic']);
  await start(now);
  assert.equal(await sql('SELECT v FROM cu053_kept; SHOW ssl;'), 'synthetic\non');
  assert.equal(await redis('GET', 'cu053:kept'), 'synthetic');
  pass('volumes made before CU-053 keep their data and are served with TLS only');

  await run(process.execPath, ['scripts/infra/provision-databases.mjs', '--project', project]);
  await docker('--profile', 'migrate', 'run', '--rm', '-T', '--no-deps', 'location-svc-migrate');
  pass('a migration job reaches its database with the server certificate verified');

  await Promise.all(['location-svc', 'location-worker'].map(service => phase(service, 'access')));
  await phase('location-svc', 'service');
  await phase('location-worker', 'worker');
  assert.match(await docker('--profile', '*', 'run', '--rm', '-T', '--no-deps', '--entrypoint', 'python', 'location-worker', '-m', 'location_svc.redis_client'), /^redis answers$/m);

  // The confirmed sample is out of the queue, but in the file until Redis rewrites it.
  assert.notEqual(await inFile('synthetic-1'), '0');
  await redis('CONFIG', 'SET', 'rdbcompression', 'no'); // compressed text could not be found
  await phase('location-worker', 'rewrite');
  for (let i = 0; ; i++) {
    if (await inFile('synthetic-1') === '0') break;
    assert.ok(i < 40, 'the trimmed sample is still in the AOF file');
    await new Promise(resolve => { setTimeout(resolve, 250); });
  }
  assert.notEqual(await inFile('synthetic-2'), '0');
  pass('after a rewrite the current AOF files no longer contain a trimmed sample; the open sample stays');

  assert.equal(await redis('CONFIG', 'GET', 'appendfsync'), 'appendfsync\nalways');
  await docker('kill', '-s', 'KILL', 'redis');
  await start(now);
  await redis('CONFIG', 'SET', 'maxmemory', '1');
  await phase('location-svc', 'full');
  await phase('location-worker', 'drain');
  await docker('restart', 'redis');
  await start(now);
  assert.equal(await redis('CONFIG', 'GET', 'maxmemory-policy'), 'maxmemory-policy\nnoeviction');
  assert.equal(await redis('CONFIG', 'GET', 'maxmemory'), `maxmemory\n${192 * 1024 * 1024}`);

  const logs = await docker('logs', '--no-color', 'postgres', 'redis');
  const inspected = await run('docker', ['inspect', ...(await docker('ps', '-q', 'postgres', 'redis')).split(/\s+/)]);
  for (const name of ['postgres', 'redis', 'redis_health', 'location_svc_redis', 'location_worker_redis', 'location_svc_app']) {
    const secret = fs.readFileSync(path.join(root, `infra/compose/secrets/${name}_password.txt`), 'utf8');
    assert.ok(!logs.includes(secret) && !inspected.includes(secret), `${name}: password in logs or container settings`);
  }
  assert.ok(!/PRIVATE KEY/.test(logs + inspected));
  assert.ok(JSON.parse(inspected).every(c => !Object.values(c.NetworkSettings.Ports ?? {}).some(p => p?.length)), 'published port');
  pass('no password or key in logs or container settings, and no published port');

  await start(before);
  assert.equal(await sql('SELECT v FROM cu053_kept; SHOW ssl;'), 'synthetic\noff');
  assert.equal(await run('docker', [...before, 'exec', '-T', 'redis', 'redis-cli', 'GET', 'cu053:kept']), 'synthetic');
  pass('rollback: the earlier configuration starts on the same volumes with the data intact');
} catch (error) {
  console.log((await run('docker', [...now, 'logs', '--no-color', '--tail', '30'], { allowFailure: true })).slice(-5000));
  throw error;
} finally {
  await run('docker', [...now, '--profile', '*', 'down', '-v', '--timeout', '5'], { allowFailure: true });
  fs.rmSync(files, { recursive: true });
  pass(`isolated project ${project} and its volumes removed`);
}
