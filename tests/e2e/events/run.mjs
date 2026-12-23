#!/usr/bin/env node
// CU-052: dead letters on the real broker: a failed event raises an alert, is sent again by the tool and applied once.
//
// Uses its own Compose project with its own volumes, all removed at the end. The development project is untouched.
// Usage: node tests/e2e/events/run.mjs [--no-build]
// Needs: Docker and the local secrets and certificates.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..');
const project = `circleup-events-${randomBytes(3).toString('hex')}`;
const user = process.getuid ? [process.getuid(), process.getgid()] : [10001, 10001];
const env = { ...process.env, CIRCLEUP_SERVICE_UID: String(user[0]), CIRCLEUP_SERVICE_GID: String(user[1]) };
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'), '-f', path.join(here, 'compose.yaml')];
const QUEUE = 'identity-svc.account.data_erased', steps = fs.readFileSync(path.join(here, 'steps.py'), 'utf8');

function run(command, args, { input, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('error', reject);
    child.on('close', status => (status === 0 || allowFailure ? resolve(out.trim()) : reject(new Error(`${command} ${args.join(' ')}\n${out}`))));
    child.stdin.end(input);
  });
}
const docker = (...args) => run('docker', [...compose, ...args]);
const step = (service, ...args) => run('docker', [...compose, 'exec', '-T', service, 'python', '-', ...args], { input: steps });
const tool = (args = [], options = {}) => run('node', ['scripts/infra/dead-letters.mjs', ...args, '--project', project], options);
const pass = message => console.log(`PASS: ${message}`);

/** RabbitMQ refreshes these counts only every few seconds. */
async function shows(expected) {
  for (let i = 0; ; i++) {
    const text = await tool([], { allowFailure: true });
    if (text === expected) return;
    assert.ok(i < 30, `expected "${expected}", got "${text}"`);
    await new Promise(resolve => { setTimeout(resolve, 500); });
  }
}

try {
  if (!process.argv.includes('--no-build')) await docker('build', '-q', 'identity-svc', 'group-svc');
  await docker('up', '-d', '--wait', '--wait-timeout', '120', 'postgres', 'rabbitmq');
  await Promise.all(['databases', 'broker'].map(w => run('node', [`scripts/infra/provision-${w}.mjs`, '--project', project])));
  await Promise.all(['identity', 'group'].map(s => docker('--profile', 'migrate', 'run', '--rm', '-T', '--no-deps', `${s}-svc-migrate`)));
  await docker('--profile', 'services', 'up', '-d', '--no-build', '--no-deps', '--wait', '--wait-timeout', '120', 'identity-svc', 'group-svc');

  await shows('No dead letters');
  await tool(); // exit status 0
  pass('no alert while the dead-letter queues are empty');

  await step('group-svc', 'publish', '3');
  const log = await step('identity-svc', 'fail', '3');
  assert.equal(log.match(new RegExp(`"level":"ERROR".*moved to dead-letter queue ${QUEUE}\\.dead`, 'g'))?.length, 3, log);
  await shows(`${QUEUE}: 3`);
  await assert.rejects(tool(), new RegExp(`${QUEUE}: 3`));
  pass('each failed event is logged as an error with its queue, and the check fails');

  assert.equal(await tool(['--resend', QUEUE]), 'Sent again: 3');
  await shows('No dead letters');
  await step('identity-svc', 'fail', '3');
  await shows(`${QUEUE}: 3`);
  pass('events that fail again return to the dead-letter queue');

  assert.equal(await tool(['--resend', QUEUE]), 'Sent again: 3');
  assert.equal(await step('identity-svc', 'apply', '3'), "['synthetic-0', 'synthetic-1', 'synthetic-2']");
  await shows('No dead letters');
  assert.equal(await tool(['--resend', QUEUE]), 'Sent again: 0');
  pass('events sent again are accepted with their original sender and applied exactly once');

  await assert.rejects(tool(['--resend', 'identity-svc.unknown']), /unknown queue/);
  assert.doesNotMatch(await docker('exec', '-T', 'rabbitmq', 'rabbitmqctl', '-q', 'list_users'), /circleup_resend/);
  pass('the temporary broker user is gone');
} catch (error) {
  console.log((await run('docker', [...compose, 'logs', '--no-color', '--tail', '40', 'identity-svc', 'group-svc', 'rabbitmq'], { allowFailure: true })).slice(-5000));
  throw error;
} finally {
  await run('docker', [...compose, '--profile', '*', 'down', '-v', '--timeout', '10'], { allowFailure: true });
  pass(`isolated project ${project} and its volumes removed`);
}
