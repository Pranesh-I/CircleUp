import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../', import.meta.url));
const projectIndex = process.argv.indexOf('--project');
const project = projectIndex > 0 ? process.argv[projectIndex + 1] : 'circleup';
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml')];
const desktopDocker = path.join(process.env.LOCALAPPDATA || '', 'Programs/DockerDesktop/resources/bin/docker.exe');
const docker = process.env.DOCKER_BIN || (process.platform === 'win32' && fs.existsSync(desktopDocker)
  ? desktopDocker : 'docker');
const token = `cu008_${randomUUID().replaceAll('-', '')}`;
const image = `circleup-cu008-client:${token}`;
const clientName = `circleup-${token}`;
const secrets = path.join(root, 'infra/compose/secrets');

// Container recreation is intentional and restricted to these two services.
// Never recreate PostgreSQL, delete volumes or operate on another Compose project.
if (process.argv[2] !== '--recreate' || process.argv.length !== (projectIndex > 0 ? 5 : 3)) {
  throw new Error('Usage: node scripts/infra/verify-infrastructure.mjs --recreate [--project <compose project>] (briefly recreates only Redis/RabbitMQ)');
}

function run(args, options = {}) {
  const result = spawnSync(docker, args, { cwd: root, encoding: 'utf8', timeout: 300_000, ...options });
  if (result.error || result.status !== 0) {
    throw new Error(`Docker ${args[0]} failed: ${result.error?.message || result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}
const inspect = id => JSON.parse(run(['inspect', id]))[0];
const idFor = service => run([...compose, 'ps', '-q', service]);

async function healthy(service) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const id = idFor(service);
    if (id && inspect(id).State.Health?.Status === 'healthy') return id;
    if (attempt % 10 === 0) console.log(`Waiting for ${service} health...`);
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error(`${service} failed to become healthy; inspect its sanitized logs`);
}

function client(mode, network, extra = []) {
  const mounted = mode.startsWith('redis') ? ['redis_password.txt', 'pki/runtime/ca.crt']
    : mode.startsWith('rabbit') ? ['rabbitmq_password.txt', 'pki/runtime/ca.crt',
      'pki/runtime/infra-verifier/tls.crt', 'pki/runtime/infra-verifier/tls.key',
      'pki/fixtures/untrusted.crt', 'pki/fixtures/untrusted.key'] : [];
  const args = ['run', '--rm', '--name', clientName, '--network', network,
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--read-only',
    '--mount', `type=bind,src=${path.join(root, 'scripts/infra/check-infrastructure.py')},dst=/checks.py,readonly`];
  for (const file of mounted) {
    const target = file === 'pki/runtime/ca.crt' ? 'ca.crt'
      : file === 'pki/runtime/infra-verifier/tls.crt' ? 'client.crt'
      : file === 'pki/runtime/infra-verifier/tls.key' ? 'client.key'
      : file.startsWith('pki/fixtures/') ? path.basename(file) : file;
    args.push('--mount', `type=bind,src=${path.join(secrets, file)},dst=/run/circleup-secrets/${target},readonly`);
  }
  const output = run([...args, image, 'python', '-B', '/checks.py', mode, token, ...extra]);
  if (output) console.log(output);
}

function audit(service, network) {
  const detail = inspect(idFor(service));
  assert.deepEqual(Object.keys(detail.NetworkSettings.Networks), [network], `${service}: unexpected network`);
  assert.ok(Object.values(detail.NetworkSettings.Ports || {}).every(ports => !ports?.length), `${service}: published host port`);
  assert.equal(detail.HostConfig.RestartPolicy.Name, 'unless-stopped');
  const persistent = detail.Mounts.filter(mount => mount.Type === 'volume');
  assert.equal(persistent.length, 1, `${service}: expected one named data volume`);
  assert.equal(persistent[0].Name, `${project}_${service}_data`);
  // Scan without printing inspect/log data, because failed checks must not leak it.
  const logs = spawnSync(docker, ['logs', detail.Id], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(logs.status, 0, `${service}: could not inspect logs`);
  const evidence = JSON.stringify(detail) + logs.stdout + logs.stderr;
  for (const name of ['postgres', 'redis', 'rabbitmq']) {
    const secret = fs.readFileSync(path.join(secrets, `${name}_password.txt`), 'utf8');
    assert.ok(!evidence.includes(secret), `${service}: credential appeared in metadata/logs`);
  }
  console.log(`PASS: ${service} network, unpublished ports, persistent volume, restart policy and credential-free metadata/logs`);
  return detail.NetworkSettings.Networks[network].IPAddress;
}

run([...compose, 'config', '--quiet']);
const model = JSON.parse(run([...compose, 'config', '--format', 'json']));
assert.equal(model.name, project, 'Verifier is restricted to one CircleUp project');
assert.equal(model.networks.data_net.internal, true);
const network = model.networks.data_net.name;
assert.equal(network, `${project}_data_net`);
const pgBefore = inspect(idFor('postgres'));
const pgMount = pgBefore.Mounts.find(mount => mount.Type === 'volume').Name;
assert.equal(pgBefore.State.Health.Status, 'healthy');

// Temporary client image isolates Pika from application/host dependencies.
// Its base is the verified Python image digest, and it contains no credentials.
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'circleup-cu008-client-'));
let imageBuilt = false;
let testStarted = false;
try {
  fs.writeFileSync(path.join(temporary, 'Dockerfile'),
    'FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e\n'
    + 'RUN pip install --no-cache-dir --disable-pip-version-check pika==1.3.2\n');
  console.log('Building disposable CU-008 test client (Pika 1.3.2)...');
  run(['build', '-q', '-t', image, temporary]);
  imageBuilt = true;
  await healthy('redis');
  await healthy('rabbitmq');
  testStarted = true;
  client('redis', network);
  client('rabbit', network);
  client('redis-seed', network);
  client('rabbit-seed', network);
  console.log('Recreating only Redis and RabbitMQ; named volumes retained...');
  const redisBefore = idFor('redis');
  const rabbitBefore = idFor('rabbitmq');
  run([...compose, 'up', '-d', '--no-deps', '--force-recreate', 'redis', 'rabbitmq']);
  const redisAfter = await healthy('redis');
  const rabbitAfter = await healthy('rabbitmq');
  assert.notEqual(redisBefore, redisAfter);
  assert.notEqual(rabbitBefore, rabbitAfter);
  client('redis-check', network);
  client('rabbit-check', network);
  const redisIP = audit('redis', network);
  const rabbitIP = audit('rabbitmq', network);
  const postgresIP = audit('postgres', network);
  client('network-deny', 'bridge', [
    'postgres:5432', 'redis:6379', 'rabbitmq:5671',
    `${postgresIP}:5432`, `${redisIP}:6379`, `${rabbitIP}:5671`,
  ]);

  // Read-only PostgreSQL regression check; password stays inside its container.
  const query = 'export PGPASSWORD="$(cat /run/secrets/postgres_password)"; '
    + 'psql -h 127.0.0.1 -U circleup_admin -d postgres -Atqc "SELECT 1"';
  assert.equal(run(['exec', pgBefore.Id, 'sh', '-ec', query]), '1');
  // Structured argv avoids PowerShell/native quoting changes in nested SQL.
  const pgClient = ['run', '--rm', '--network', network, '--cap-drop', 'ALL',
    '--mount', `type=bind,src=${path.join(secrets, 'postgres_password.txt')},dst=/run/secrets/postgres_password,readonly`,
    '--entrypoint', 'sh', model.services.postgres.image, '-ec'];
  // CU-053: over the network the administrator is refused, even with the right password.
  const remote = spawnSync(docker, [...pgClient, query.replace('127.0.0.1', 'postgres')], { cwd: root, encoding: 'utf8', timeout: 30_000 });
  assert.notEqual(remote.status, 0);
  assert.match(remote.stderr, /no pg_hba.conf entry/);
  const invalid = spawnSync(docker, ['exec', pgBefore.Id, 'sh', '-ec',
    'export PGPASSWORD=cu008-invalid; psql -h 127.0.0.1 -U circleup_admin -d postgres -Atqc "SELECT 1"'],
  { cwd: root, encoding: 'utf8', timeout: 30_000 });
  assert.notEqual(invalid.status, 0);
  assert.ok(invalid.stderr?.includes('password authentication failed'), 'Expected PostgreSQL password rejection');
  const pgAfter = inspect(idFor('postgres'));
  assert.equal(pgAfter.Id, pgBefore.Id, 'PostgreSQL container was unexpectedly replaced');
  assert.equal(pgAfter.Mounts.find(mount => mount.Type === 'volume').Name, pgMount);
  assert.equal(pgAfter.State.Health.Status, 'healthy');
  console.log('PASS: PostgreSQL local SQL, network administrator and wrong-password rejection and original healthy container/volume preserved');
  console.log('PASS: CU-008 infrastructure verification completed');
} finally {
  // Clean up only this run's keys, queues, client and uniquely tagged image.
  // Cleanup failures are visible so abandoned test resources are not hidden.
  let cleanupFailed = false;
  if (testStarted) {
    for (const mode of ['redis-cleanup', 'rabbit-cleanup']) {
      try { client(mode, network); }
      catch (error) { cleanupFailed = true; console.error(`Cleanup failed: ${error.message}`); }
    }
  }
  const stillRunning = spawnSync(docker, ['ps', '-aq', '--filter', `name=^/${clientName}$`], { encoding: 'utf8' });
  if (stillRunning.stdout?.trim()) run(['rm', '-f', clientName]);
  if (imageBuilt) run(['image', 'rm', image]);
  assert.ok(fs.realpathSync(temporary).startsWith(fs.realpathSync(os.tmpdir()) + path.sep));
  assert.ok(path.basename(temporary).startsWith('circleup-cu008-client-'));
  fs.rmSync(temporary, { recursive: true });
  if (cleanupFailed) throw new Error(`Temporary test resource cleanup incomplete for ${token}`);
}
