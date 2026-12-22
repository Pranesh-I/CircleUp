#!/usr/bin/env node
// CU-016: create the RabbitMQ users, permissions, exchanges and queues.
//
// Idempotent and additive: safe to re-run on an existing volume. It never deletes a
// queue, message or user. Re-running also applies changed passwords and permissions.
//
// infra/rabbitmq/topology.json is generated from the event contracts. Each service has
// its own user, which may only publish its own event types to one exchange and read its
// own queues. It cannot create or delete anything.
//
// Passwords come from infra/compose/secrets/<service>_broker_password.txt and are sent
// as salted hashes, so plaintext never reaches the broker. Run bootstrap-secrets.mjs first.
//
// Usage: node scripts/infra/provision-broker.mjs [--project <compose project>]
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const index = process.argv.indexOf('--project');
const project = index > 0 ? process.argv[index + 1] : 'circleup';
const definitions = JSON.parse(fs.readFileSync(path.join(root, 'infra/rabbitmq/topology.json'), 'utf8'));

function passwordHash(service) {
  const file = path.join(root, `infra/compose/secrets/${service.replaceAll('-', '_')}_broker_password.txt`);
  if (!fs.existsSync(file)) throw new Error(`${service}: broker password missing; run node scripts/infra/bootstrap-secrets.mjs`);
  const password = fs.readFileSync(file, 'utf8');
  if (!/^[0-9a-f]{64}$/.test(password)) throw new Error(`${service}: broker password must be 64 lowercase hex bytes without CR/LF/BOM`);
  const salt = randomBytes(4);
  return Buffer.concat([salt, createHash('sha256').update(salt).update(password).digest()]).toString('base64');
}

for (const user of definitions.users) {
  user.password_hash = passwordHash(user.name);
  user.hashing_algorithm = 'rabbit_password_hashing_sha256';
  user.limits = {};
}
// rabbitmqctl cannot read definitions from a pipe in this image, so they pass through a
// private file in the container's memory-only directory, removed on every exit.
const importScript = `set -eu
umask 077
file=$(mktemp /tmp/circleup-rabbitmq/definitions.XXXXXX)
trap 'rm -f "$file"' EXIT
cat > "$file"
rabbitmqctl -q import_definitions "$file" --format json </dev/null`;
const result = spawnSync('docker', ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'),
  'exec', '-T', 'rabbitmq', 'sh', '-c', importScript],
{ cwd: root, input: JSON.stringify(definitions), encoding: 'utf8', timeout: 120_000 });
if (result.error || result.status !== 0) {
  throw new Error(`broker provisioning failed: ${result.error?.message || result.stderr.trim() || result.stdout.trim()}`);
}
console.log(`PASS: ${definitions.users.length} broker users and ${definitions.queues.length} queues converged`);
