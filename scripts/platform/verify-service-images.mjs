#!/usr/bin/env node
// CU-013: build the eight domain service images and verify them running.
//
// Uses the main Compose file's opt-in `services` profile under an isolated
// project name, so CU-008 data services, volumes and networks are never
// touched. Requires the CU-011 PKI (node scripts/infra/bootstrap-secrets.mjs).
// Images circleup/<service>:dev are kept as build cache; everything else the
// verifier starts is removed in `finally`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ports = {
  'identity-svc': 50051, 'group-svc': 50052, 'expense-svc': 50054, 'location-svc': 50055,
  'media-svc': 50056, 'call-svc': 50057, 'event-svc': 50058, 'notification-svc': 50059,
};
const services = Object.keys(ports);
// CU-014: each service mounts only its own runtime (DML) database role password.
const appRole = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(root, 'infra/postgres/service-databases.json'), 'utf8'))
  .services.map(e => [e.service, e.app_role]));
const project = 'circleup-svc-verify';
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'), '--profile', 'services'];
const pki = path.join(root, 'infra/compose/secrets/pki/runtime');
const imageUser = '10001:10001';
// Linux file-backed secrets keep the host owner (see CU-011); Docker Desktop
// on Windows/macOS presents them readable, so the image user is kept there.
const runtimeUser = process.getuid ? `${process.getuid()}:${process.getgid()}` : imageUser;
const environment = {
  ...process.env,
  CIRCLEUP_SERVICE_UID: runtimeUser.split(':')[0],
  CIRCLEUP_SERVICE_GID: runtimeUser.split(':')[1],
};

function run(args, { allowFailure = false, timeout = 600_000 } = {}) {
  const result = spawnSync('docker', args, { cwd: root, env: environment, encoding: 'utf8', timeout });
  if (!allowFailure && (result.error || result.status !== 0)) {
    throw new Error(result.error?.message || `${result.stderr}${result.stdout}` || 'Docker failed');
  }
  return allowFailure ? result : result.stdout.trim();
}
const brokerSecret = name => `${name.replaceAll('-', '_')}_broker_password`;
// CU-053: Location is the only service that uses Redis, as its own Redis user.
const redisSecret = name => (name === 'location-svc' ? ['location_svc_redis_password'] : []);
// Media is the only service that reaches object storage, with its own account.
const storageSecret = name => (name === 'media-svc' ? ['media_svc_storage_password'] : []);
// Only Identity can make contact references.
const keySecret = name => (name === 'identity-svc' ? ['identity_svc_contact_reference_key'] : []);
const networksOf = name => ['data_net', ...storageSecret(name).map(() => 'storage_net'), 'svc_net'];
const pass = message => console.log(`PASS: ${message}`);

// --- static model ------------------------------------------------------------
assert.ok(fs.existsSync(path.join(pki, 'ca.crt')), 'CU-011 PKI missing: run node scripts/infra/bootstrap-secrets.mjs');
const model = JSON.parse(run([...compose, 'config', '--format', 'json']));
assert.deepEqual(Object.keys(model.services).filter(s => s.endsWith('-svc')).sort(), [...services].sort());
for (const name of services) {
  const service = model.services[name];
  assert.equal(service.user, runtimeUser, `${name}: runtime user`);
  assert.ok(!service.ports?.length, `${name}: must not publish host ports`);
  assert.deepEqual(Object.keys(service.networks).sort(), networksOf(name), `${name}: networks`);
  assert.equal(service.read_only, true);
  assert.deepEqual(service.cap_drop, ['ALL']);
  assert.deepEqual(service.secrets.map(s => s.source).sort(),
    ['circleup_ca_cert', `${name}_tls_cert`, `${name}_tls_key`, `${appRole[name]}_password`, brokerSecret(name), ...redisSecret(name), ...storageSecret(name), ...keySecret(name)].sort());
  assert.ok(!service.secrets.some(s => s.source.includes('migrator')), `${name}: migration credentials must not be mounted`);
  for (const mount of service.secrets) {
    const file = model.secrets[mount.source].file.replaceAll('\\', '/');
    assert.ok(!file.includes('/authority/'), 'CA signing material must never be mounted');
    assert.ok(mount.source === 'circleup_ca_cert' || file.includes(`/runtime/${name}/`)
      || file.endsWith(`/secrets/${appRole[name]}_password.txt`)
      || file.endsWith(`/secrets/${brokerSecret(name)}.txt`)
      || [...redisSecret(name), ...storageSecret(name), ...keySecret(name)].some(secret => file.endsWith(`/secrets/${secret}.txt`)), `${name}: foreign secret mounted`);
  }
}
pass('Compose model: eight profile-gated services, own TLS identity and own app-role DB and broker passwords only, svc_net + data_net (Media also storage_net), no host ports');
assert.equal(run([...compose, 'ps', '-aq']), '', `Existing ${project} containers found: inspect them before rerunning`);

// --- images --------------------------------------------------------------------
console.log('Building eight service images (hash-locked dependencies)...');
run([...compose, 'build', '--pull=false', ...services]);
for (const name of services) {
  const image = JSON.parse(run(['image', 'inspect', `circleup/${name}:dev`]))[0];
  const config = image.Config;
  assert.equal(config.User, imageUser, `${name}: image must run as non-root 10001`);
  assert.deepEqual(Object.keys(config.ExposedPorts || {}), [`${ports[name]}/tcp`]);
  assert.deepEqual(config.Entrypoint, ['python', '-m', name.replace('-', '_')]);
  assert.ok(config.Env.includes(`CIRCLEUP_SERVICE_NAME=${name}`));
  assert.ok(config.Healthcheck?.Test?.join(' ').includes('circleup_grpc.health_probe'), `${name}: healthcheck`);
  assert.equal(config.StopSignal, 'SIGTERM');
  const listing = run(['run', '--rm', '--network', 'none', '--entrypoint', 'sh', `circleup/${name}:dev`, '-c',
    'ls /app; find / -xdev \\( -name "*.key" -o -name "*.pem" -o -name ".env*" -o -name "*.pass" \\) '
    + '-not -path "/opt/venv/*" -not -path "/usr/*" -not -path "/etc/ssl*" 2>/dev/null; true']);
  assert.deepEqual(listing.split(/\s+/).filter(Boolean).sort(), ['circleup', 'circleup_db', 'circleup_events', 'circleup_grpc', name.replace('-', '_')].sort(),
    `${name}: image must contain only platform + service code and no key material`);
}
pass('images: non-root 10001, single exposed registry port, entrypoint, healthcheck, SIGTERM, no key material baked in');

// --- runtime -------------------------------------------------------------------
let started = false;
try {
  started = true;
  run([...compose, 'up', '-d', '--no-build', '--wait', '--wait-timeout', '150', ...services]);
  for (const name of services) {
    const id = run([...compose, 'ps', '--all', '-q', name]);
    assert.ok(id, `${name}: container not created`);
    const detail = JSON.parse(run(['inspect', id]))[0];
    assert.equal(detail.State.Health?.Status, 'healthy', `${name}: not healthy`);
    assert.equal(detail.Config.User, runtimeUser);
    assert.ok(detail.HostConfig.ReadonlyRootfs);
    assert.deepEqual(detail.HostConfig.CapDrop, ['ALL']);
    assert.deepEqual(Object.keys(detail.NetworkSettings.Networks).sort(), networksOf(name).map(network => `${project}_${network}`));
    assert.ok(!Object.values(detail.NetworkSettings.Ports || {}).some(p => p?.length), `${name}: published port`);
    const secrets = detail.Mounts.filter(m => m.Destination.startsWith('/run/secrets/'));
    assert.deepEqual(secrets.map(m => m.Destination).sort(),
      ['/run/secrets/broker_password', '/run/secrets/ca.crt', ...keySecret(name).map(() => '/run/secrets/contact_reference_key'), '/run/secrets/db_password',
        ...redisSecret(name).map(() => '/run/secrets/redis_password'), ...storageSecret(name).map(() => '/run/secrets/storage_password'), '/run/secrets/tls.crt', '/run/secrets/tls.key']);
    assert.ok(secrets.find(m => m.Destination === '/run/secrets/db_password').Source.replaceAll('\\', '/')
      .endsWith(`${appRole[name]}_password.txt`), `${name}: foreign database password mounted`);
    assert.ok(secrets.find(m => m.Destination === '/run/secrets/broker_password').Source.replaceAll('\\', '/')
      .endsWith(`/${brokerSecret(name)}.txt`), `${name}: foreign broker password`);
    assert.ok(secrets.every(m => !m.RW));
    const logs = run(['logs', id]);
    assert.ok(logs.includes('with mutual TLS'), `${name}: startup log`);
    assert.ok(!/PRIVATE KEY|BEGIN CERTIFICATE/.test(logs), `${name}: key material in logs`);
    pass(`${name}: healthy via own-identity mTLS probe; read-only, caps dropped, own secrets read-only, ${networksOf(name).join(' + ')}, no host ports`);
  }

  // In-network client as api-gateway, using a built service image (no extra dependencies).
  const bind = (source, target) => ['--mount', `type=bind,source=${source},target=${target},readonly`];
  console.log(run(['run', '--rm', '--network', `${project}_svc_net`, '--user', runtimeUser,
    '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    ...bind(path.join(pki, 'ca.crt'), '/run/secrets/ca.crt'),
    ...bind(path.join(pki, 'api-gateway', 'tls.crt'), '/run/secrets/tls.crt'),
    ...bind(path.join(pki, 'api-gateway', 'tls.key'), '/run/secrets/tls.key'),
    ...bind(path.join(root, 'scripts/platform/check-services.py'), '/checks/check_services.py'),
    '--entrypoint', 'python', 'circleup/identity-svc:dev', '-B', '/checks/check_services.py']));

  // An image refuses to run as another service.
  const wrong = run(['run', '--rm', '--network', 'none', '-e', 'CIRCLEUP_SERVICE_NAME=expense-svc',
    'circleup/group-svc:dev'], { allowFailure: true, timeout: 60_000 });
  assert.equal(wrong.status, 2, 'misconfigured service must exit 2');
  assert.match(wrong.stderr, /this entrypoint serves 'group-svc'/);
  assert.doesNotMatch(wrong.stderr, /Traceback/);
  pass('group-svc image refuses CIRCLEUP_SERVICE_NAME=expense-svc with exit 2 and no traceback');

  // SIGTERM to PID 1 triggers graceful shutdown and a clean exit.
  const groupId = run([...compose, 'ps', '-q', 'group-svc']);
  run([...compose, 'stop', '--timeout', '15', 'group-svc']);
  const stopped = JSON.parse(run(['inspect', groupId]))[0].State;
  assert.equal(stopped.ExitCode, 0, 'graceful stop must exit 0');
  const stopLogs = run(['logs', groupId]);
  assert.ok(stopLogs.includes('graceful shutdown started') && stopLogs.includes('gRPC server stopped'));
  pass('group-svc: SIGTERM -> NOT_SERVING, drain, exit 0');
} catch (error) {
  for (const args of [[...compose, 'ps', '--all'], [...compose, 'logs', '--no-color', '--tail', '40', ...services]]) {
    try { console.error(run(args)); } catch { console.error('Could not collect service diagnostics.'); }
  }
  throw error;
} finally {
  if (started) {
    // This isolated project has no volumes and no data services.
    run([...compose, 'down', '--timeout', '15']);
    pass(`isolated ${project} containers and network removed; CU-008 data untouched`);
  }
}
