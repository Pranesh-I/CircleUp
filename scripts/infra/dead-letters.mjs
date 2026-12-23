#!/usr/bin/env node
// CU-052: check the dead-letter queues, or send the messages of one of them again.
//
// Without --resend it changes nothing, lists the queues that have messages and exits with 1
// if there are any, so a scheduler or monitor can use it as an alert.
//
// Fix the cause first: a message that fails again returns to the dead-letter queue. Sending
// one twice is harmless, because every consumer remembers the events it applied.
//
// No permanent user may do this. The script creates a broker user for one run that may read
// this one dead-letter queue and keep the original sender's name, and deletes it at the end.
// The service's container must be running, because its broker client is used.
//
// Usage: node scripts/infra/dead-letters.mjs [--resend <queue>] [--project <compose project>]
//        node scripts/infra/dead-letters.mjs --resend group-svc.audit.recorded
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { project, resend: queue } = parseArgs({ options: { project: { type: 'string', default: 'circleup' }, resend: { type: 'string' } } }).values;
const topology = JSON.parse(fs.readFileSync(path.join(root, 'infra/rabbitmq/topology.json'), 'utf8'));
const vhost = topology.vhosts[0].name;
const names = topology.queues.map(q => q.name);

function exec(service, command, input) {
  const result = spawnSync('docker', ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'),
    'exec', '-T', service, ...command], { cwd: root, input, encoding: 'utf8', timeout: 300_000 });
  if (result.error || result.status !== 0) {
    throw new Error(`${service}: ${result.error?.message || result.stderr.trim() || result.stdout.trim()}`);
  }
  return result.stdout.trim();
}

if (queue === undefined) {
  const lines = exec('rabbitmq', ['rabbitmqctl', '-q', 'list_queues', '-p', vhost, 'name', 'messages']).split('\n');
  const waiting = lines.map(l => l.trim().split(/\s+/)).filter(([name, count]) => name.endsWith('.dead') && Number(count) > 0);
  console.log(waiting.length ? waiting.map(([name, count]) => `${name.slice(0, -5)}: ${count}`).join('\n') : 'No dead letters');
  process.exit(waiting.length ? 1 : 0);
}
if (!names.includes(`${queue}.dead`)) {
  console.error(`unknown queue ${queue}; one of:\n${names.filter(n => names.includes(`${n}.dead`)).join('\n')}`);
  process.exit(2);
}
const user = `circleup_resend_${randomBytes(4).toString('hex')}`, password = randomBytes(32).toString('hex');
const definitions = {
  users: [{ name: user, password, tags: ['impersonator'], limits: {} }],
  permissions: [{ user, vhost, configure: '^$', write: '^amq\\.default$', read: `^${`${queue}.dead`.replaceAll('.', '\\.')}$` }],
};
// As in provision-broker.mjs: the password passes through a private file in memory.
const importScript = `set -eu
umask 077
file=$(mktemp /tmp/circleup-rabbitmq/definitions.XXXXXX)
trap 'rm -f "$file"' EXIT
cat > "$file"
rabbitmqctl -q import_definitions "$file" --format json </dev/null`;
try {
  exec('rabbitmq', ['sh', '-c', importScript], JSON.stringify(definitions));
  const sent = exec(queue.split('.')[0], ['python', '-m', 'circleup_events.dead_letters'], JSON.stringify({ user, password, queue }));
  console.log(`Sent again: ${sent}`);
} finally {
  exec('rabbitmq', ['rabbitmqctl', '-q', 'delete_user', user]);
}
