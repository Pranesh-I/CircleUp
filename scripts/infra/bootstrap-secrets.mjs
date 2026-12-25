import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// Resolve paths from this script so setup also works outside the repository root.
const root = fileURLToPath(new URL('../../', import.meta.url));
const secrets = path.join(root, 'infra/compose/secrets');
fs.mkdirSync(secrets, { recursive: true, mode: 0o700 });
execFileSync('git', ['check-ignore', '--quiet', 'infra/compose/secrets/probe'], { cwd: root });
const tracked = execFileSync('git', ['ls-files', '--', 'infra/compose/secrets'], { cwd: root, encoding: 'utf8' });
if (tracked.trim()) throw new Error('Secret files are tracked; resolve this before setup.');

// CU-014: one runtime (app) and one migration role per domain service database.
const registry = JSON.parse(fs.readFileSync(path.join(root, 'infra/postgres/service-databases.json'), 'utf8'));
const databaseRoles = registry.services.flatMap(entry => [entry.app_role, entry.migrator_role]);
// CU-016: one RabbitMQ user per domain service.
const brokerUsers = registry.services.map(entry => `${entry.schema}_broker`);

// CU-053: one Redis user per workload that uses Redis, and one for the health check.
const redisUsers = ['location_svc_redis', 'location_worker_redis', 'redis_health'];
// Object storage: its administrator, and Media's account for its own bucket.
const storageUsers = ['object_storage', 'media_svc_storage'];
// Identity's key for contact references. No other service gets it (docs/identity.md).
// CU-100: Call's API secret for LiveKit. Only Call and LiveKit get it.
const keys = ['identity_svc_contact_reference_key', 'livekit_api_secret'];
const names = ['postgres', 'redis', 'rabbitmq', ...databaseRoles, ...brokerUsers, ...redisUsers, ...storageUsers].map(name => `${name}_password`).concat(keys);

// Exclusive creation preserves existing passwords. Raw ASCII avoids the CRLF/BOM
// produced by some Windows text writers; validation never prints the password.
for (const name of names) {
  const target = path.join(secrets, `${name}.txt`);
  if (!fs.existsSync(target)) {
    fs.writeFileSync(target, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  }
  const content = fs.readFileSync(target);
  if (content.length !== 64 || !/^[0-9a-f]{64}$/.test(content.toString('utf8'))) {
    throw new Error(`${name}: must be exactly 64 lowercase hex bytes, without CR/LF/BOM; existing file unchanged.`);
  }
  console.log(`PASS: ${name} format; existing credentials preserved`);
}

// CU-011 generates/validates the offline CA and unique workload identities.
// Legacy self-signed files are retained but no longer mounted or trusted.
execFileSync(process.execPath, [path.join(root, 'scripts/infra/pki.mjs'), 'generate'], { cwd: root, stdio: 'inherit' });
