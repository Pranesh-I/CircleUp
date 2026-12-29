#!/usr/bin/env node
// Verify the whole local stack from empty: build, provision, migrate and run.
//
// Uses its own Compose project with its own PostgreSQL volume, all removed at
// the end. The development project, its data and other checkouts are untouched.
// Usage: node scripts/platform/verify-stack.mjs [--no-build]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const registry = JSON.parse(fs.readFileSync(path.join(root, 'infra/postgres/service-databases.json'), 'utf8')).services;
const services = registry.map(e => e.service);
const project = `circleup-verify-${randomBytes(3).toString('hex')}`;
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml')];
const user = process.getuid ? [process.getuid(), process.getgid()] : [10001, 10001];
const env = { ...process.env, CIRCLEUP_SERVICE_UID: String(user[0]), CIRCLEUP_SERVICE_GID: String(user[1]) };
const bind = (source, target) => ['--mount', `type=bind,source=${path.join(root, source)},target=${target},readonly`];
const pass = message => console.log(`PASS: ${message}`);

function run(command, args, { input, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', reject);
    child.on('close', status => (status === 0 || allowFailure
      ? resolve({ status, stdout: stdout.trim(), stderr }) : reject(new Error(`${command} ${args.slice(0, 12).join(' ')}\n${stderr}${stdout}`))));
    child.stdin.end(input);
  });
}
const docker = (args, options) => run('docker', args, options);
const psql = async (role, database, sql) => (await docker([...compose, 'exec', '-T', 'postgres', 'sh', '-ec',
  `PGPASSWORD="$(cat)" exec psql -X -q -At -h 127.0.0.1 -U ${role} -d ${database} -v ON_ERROR_STOP=1 -c "${sql}" 2>&1`],
{ input: fs.readFileSync(path.join(root, `infra/compose/secrets/${role}_password.txt`)), allowFailure: true }));
const provision = () => run(process.execPath, ['scripts/infra/provision-databases.mjs', '--project', project]);

const provisionBroker = () => run(process.execPath, ['scripts/infra/provision-broker.mjs', '--project', project]);
/** Run one phase of check-broker.py with every service's credentials, from data_net only. */
const broker = phase => docker(['run', '--rm', '--network', `${project}_data_net`, '--read-only', '--tmpfs', '/tmp:mode=1777', '--cap-drop', 'ALL', '--user', user.join(':'),
  ...bind('infra/compose/secrets', '/secrets'), ...bind('scripts/platform/check-broker.py', '/checks/check_broker.py'),
  '--entrypoint', 'python', 'circleup/identity-svc:dev', '-B', '/checks/check_broker.py', phase]);

/**
 * Wait until `list_queues` shows `expected`, and fail if it does not within `seconds`.
 * RabbitMQ refreshes these counts only every few seconds, so one look can miss a message that is already there.
 */
async function queuesShow(expected, seconds) {
  const list = columns => docker([...compose, 'exec', '-T', 'rabbitmq', 'rabbitmqctl', '-q', 'list_queues', '-p', 'circleup', ...columns]);
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const { stdout } = await list(['name', 'messages']);
    if (expected.test(stdout)) return;
    if (Date.now() >= deadline) {
      const details = await list(['name', 'state', 'messages_ready', 'messages_unacknowledged', 'consumers']);
      const log = await docker([...compose, 'logs', '--no-color', '--tail', '40', 'rabbitmq'], { allowFailure: true });
      assert.match(stdout, expected, `not seen within ${seconds} s: ${expected}\n${details.stdout}\n--- broker log ---\n${log.stdout}`);
    }
    await new Promise(resolve => { setTimeout(resolve, 250); });
  }
}

async function migrateAll() {
  const jobs = services.map(s => `${s}-migrate`);
  await docker([...compose, '--profile', 'migrate', 'up', '-d', '--no-build', '--force-recreate', ...jobs]);
  await Promise.all(jobs.map(async job => {
    const id = (await docker([...compose, '--profile', 'migrate', 'ps', '-aq', job])).stdout;
    const code = (await docker(['wait', id])).stdout;
    const logs = await docker(['logs', id]);
    assert.equal(code, '0', `${job} failed:\n${logs.stdout}${logs.stderr}`);
  }));
}

try {
  if (!process.argv.includes('--no-build')) {
    await docker([...compose, '--profile', 'services', 'build', '--pull=false']);
    pass('all service images build');
  }
  await docker([...compose, 'up', '-d', '--wait', '--wait-timeout', '120', 'postgres', 'redis', 'rabbitmq']);
  await provision();
  await provisionBroker();
  await provisionBroker(); // must converge, not fail
  await migrateAll();
  await provision(); // must not hand the version table back to the app role
  await migrateAll();
  await Promise.all(registry.map(async e => {
    const read = await psql(e.app_role, e.database, 'SELECT count(*) FROM alembic_version');
    assert.equal(read.stdout, '1', `${e.service}: ${read.stdout}`);
    const write = await psql(e.app_role, e.database, 'DELETE FROM alembic_version');
    assert.match(write.stdout, /permission denied for table alembic_version/, e.service);
  }));
  pass('eight migration jobs reach head as the migrator role, twice; the app role can read but not change versions');

  await docker([...compose, '--profile', 'services', 'up', '-d', '--no-build', '--wait', '--wait-timeout', '180', ...services, 'api-gateway']);
  const gateway = JSON.parse((await docker(['inspect', (await docker([...compose, 'ps', '-q', 'api-gateway'])).stdout])).stdout)[0];
  assert.deepEqual(Object.keys(gateway.NetworkSettings.Networks).sort(), [`${project}_edge_net`, `${project}_svc_net`]);
  assert.ok(!Object.values(gateway.NetworkSettings.Ports ?? {}).some(p => p?.length), 'gateway must not publish a host port');
  assert.ok(gateway.HostConfig.ReadonlyRootfs && !gateway.Config.Env.some(e => e.startsWith('CIRCLEUP_DB')));
  pass('all eight services and the gateway are healthy; gateway is read-only, on edge_net and svc_net, with no host port or database settings');

  const requestId = `verify-${randomBytes(6).toString('hex')}`;
  console.log((await docker(['run', '--rm', '--network', `${project}_edge_net`, '--read-only', '--cap-drop', 'ALL',
    '--user', user.join(':'), ...bind('infra/compose/secrets/pki/runtime/ca.crt', '/run/secrets/ca.crt'),
    ...bind('scripts/platform/check-gateway.py', '/checks/check_gateway.py'),
    '--entrypoint', 'python', 'circleup/identity-svc:dev', '-B', '/checks/check_gateway.py', requestId])).stdout);
  for (const name of ['api-gateway', 'identity-svc']) {
    const logs = (await docker([...compose, 'logs', '--no-color', name])).stdout;
    assert.ok(logs.includes(requestId), `${name}: request ID not found in logs`);
    assert.ok(!logs.includes('Bearer'), `${name}: credentials in logs`);
  }
  pass('one request ID links the gateway and Identity logs; no credentials logged');

  // The broker checks play the services themselves. Running ones would read the same queues.
  await docker([...compose, '--profile', 'services', 'stop', ...services]);
  console.log((await broker('access')).stdout);
  console.log((await broker('deliver')).stdout);
  await queuesShow(/^group-svc\.audit\.recorded\.dead\s+1$/m, 20);
  pass('an event that keeps failing is kept in the dead-letter queue');
  await docker([...compose, 'stop', 'rabbitmq']);
  const stored = broker('store');
  await new Promise(resolve => { setTimeout(resolve, 5000); });
  await docker([...compose, 'up', '-d', '--wait', '--wait-timeout', '120', 'rabbitmq']);
  console.log((await stored).stdout);
  await docker([...compose, 'restart', 'rabbitmq']);
  await docker([...compose, 'up', '-d', '--wait', '--wait-timeout', '120', 'rabbitmq']);
  console.log((await broker('recover')).stdout);
} catch (error) {
  const logs = await docker([...compose, '--profile', '*', 'logs', '--no-color', '--tail', '30'], { allowFailure: true });
  console.error(logs.stdout.slice(-8000));
  throw error;
} finally {
  await docker([...compose, '--profile', '*', 'down', '-v', '--timeout', '15'], { allowFailure: true });
  pass(`isolated project ${project} and its volume removed`);
}
