#!/usr/bin/env node
// Run the Python test targets in a pinned Linux container with a disposable
// PostgreSQL. Local containers avoid host products that intercept loopback TLS.
//
// Usage: node scripts/test/run.mjs [--with redis,storage] [target ...] [-- pytest args]
//        node scripts/test/run.mjs services/group-svc -- -k invite
//        node scripts/test/run.mjs --with redis services/location-svc
//
// --with adds a disposable Redis and object storage with the configuration of Compose. Without it, the
// tests that need them are skipped.
//
// The repository is mounted read-only. PostgreSQL keeps its data in memory on a
// private network, has a random name, and is removed at the end, so checkouts can
// run this at the same time and no development database is involved.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKENDS, backends } from './backends.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const compose = fs.readFileSync(path.join(root, 'infra/compose/compose.yaml'), 'utf8');
const postgres = compose.match(/image: (postgres:\S+)/)[1];
const recipe = ['scripts/test/Dockerfile', 'requirements-dev.lock.txt'].map(f => fs.readFileSync(path.join(root, f)));
const image = `circleup/test:${createHash('sha256').update(Buffer.concat(recipe)).digest('hex').slice(0, 12)}`;
const id = `circleup-test-${randomBytes(4).toString('hex')}`;
const password = randomBytes(16).toString('hex');

function docker(args, options = {}) {
  const result = spawnSync('docker', args, { cwd: root, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
}
function must(args, options) {
  const result = docker(args, options);
  if (result.status !== 0) throw new Error(result.stderr || `docker ${args[0]} failed`);
  return result.stdout;
}

if (docker(['image', 'inspect', image]).status !== 0) {
  console.log(`Building ${image}...`);
  must(['build', '-q', '-f', 'scripts/test/Dockerfile', '-t', image, '.']);
}
/** Run a command in the test image beside a disposable PostgreSQL and the backends in `extra`; returns its exit status. */
export function runInTestContainer(command, { writable = false, database = true, extra = [] } = {}) {
  const more = extra.length ? backends(extra, { id, network: id }) : null;
  try {
    must(['network', 'create', id]);
    if (database) {
      must(['run', '-d', '--rm', '--name', id, '--network', id, '--network-alias', 'test-postgres', '--memory', '512m',
        '--tmpfs', '/var/lib/postgresql/data', '-e', `POSTGRES_PASSWORD=${password}`, '-e', 'POSTGRES_USER=test_admin', postgres,
        '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off']);
      // The entrypoint restarts the server once during initialization; wait for the TCP listener.
      must(['exec', id, 'sh', '-c', 'for i in $(seq 60); do pg_isready -q -h 127.0.0.1 -U test_admin && exit 0; sleep 0.5; done; exit 1']);
    }
    more?.start();
    // Files written to the repository must belong to the caller on Linux.
    const user = writable && process.getuid ? ['--user', `${process.getuid()}:${process.getgid()}`] : [];
    return docker(['run', '--rm', '--network', id, '--read-only', '--tmpfs', '/tmp:exec,size=512m', '--memory', '3g', ...user,
      '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '-e', 'HOME=/tmp',
      '-e', `CIRCLEUP_TEST_DB_URL=postgresql://test_admin:${password}@test-postgres:5432/postgres`,
      ...(more?.options ?? []), '-e', 'CIRCLEUP_TEST_WORKERS', '-v', `${root}:/repo${writable ? '' : ':ro'}`, '-w', '/repo', image,
      ...command], { stdio: 'inherit' }).status ?? 1;
  } finally {
    more?.stop();
    docker(['rm', '-f', id]);
    docker(['network', 'rm', id]);
  }
}

if (!process.env.CIRCLEUP_TEST_LIBRARY) {
  const args = process.argv.slice(2);
  const extra = args[0] === '--with' ? args.splice(0, 2)[1]?.split(',') ?? [''] : [];
  const unknown = extra.filter(name => !BACKENDS.includes(name));
  if (unknown.length) {
    console.error(`--with takes ${BACKENDS.join(', ')}, separated by commas`);
    process.exit(2);
  }
  process.exit(runInTestContainer(['python', 'scripts/test/run_targets.py', ...args], { extra }));
}
