#!/usr/bin/env node
// Run the pull request checks locally, with the same tools and versions as CI.
//
// Usage: node scripts/ci/check.mjs              every check below, in parallel
//        node scripts/ci/check.mjs lint types   only these
//
//   lint       ruff, shell syntax, GitHub workflow lint
//   types      mypy
//   contracts  generated files, buf lint and format, breaking changes
//   secrets    gitleaks over the Git history and tracked files
//   deps       known vulnerabilities in every lock file
//   images     vulnerabilities in the built images (build them first) and in the pinned object storage images
//
// Unit tests: node scripts/test/run.mjs. Compose: node scripts/platform/verify-stack.mjs.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tools = JSON.parse(fs.readFileSync(path.join(root, 'scripts/ci/tools.json'), 'utf8'));
const node = (...args) => [process.execPath, args];
const docker = (image, args, options = []) => ['docker', ['run', '--rm', ...options, '-v', `${root}:/repo:ro`, '-w', '/repo', image, ...args]];
const python = (...args) => node('scripts/ci/python.mjs', ...args);
const services = fs.readdirSync(path.join(root, 'services'));
const locks = ['packages/circleup-grpc', 'packages/circleup-db', 'packages/circleup-events', 'gateway', ...services.map(s => `services/${s}`)]
  .map(d => `${d}/requirements.lock.txt`).concat('requirements-dev.lock.txt', 'scripts/infra/object-storage/requirements.lock.txt')
  .filter(f => /^[a-z].*==/im.test(fs.readFileSync(path.join(root, f), 'utf8')));
const images = [...services, 'api-gateway', 'livekit'].map(s => `circleup/${s}:dev`)
  .concat([...new Set(['compose.yaml', 'storage-browser.yaml', 'phone-gateway.yaml', 'livekit.yaml']
    .flatMap(f => fs.readFileSync(path.join(root, 'infra/compose', f), 'utf8').match(/cgr\.dev\/chainguard\/\S+/g)))]);
// Fail on fixable HIGH and CRITICAL findings; others have no action to take yet.
const trivy = 'trivy image --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --skip-version-check --skip-db-update';

const checks = {
  lint: [
    python('ruff', 'check', '--no-cache', '.'),
    docker(tools.actionlint, ['-color'], ['--network', 'none']),
    docker(tools.actionlint, ['-c', 'for f in $(find scripts infra -name "*.sh"); do head -1 "$f" | grep -q bash || sh -n "$f" || exit 1; done'], ['--network', 'none', '--entrypoint', 'sh']),
  ],
  types: [python('mypy', '--cache-dir=/tmp/mypy', ...['packages/circleup-grpc/src', 'packages/circleup-db/src', 'packages/circleup-events/src', 'gateway/src', ...services.map(s => `services/${s}/src`)])],
  contracts: [
    node('scripts/contracts/generate.mjs', '--check'),
    docker(tools.buf, ['lint', 'proto'], ['--network', 'none']),
    docker(tools.buf, ['format', '--diff', '--exit-code', 'proto'], ['--network', 'none']),
    node('scripts/contracts/check-compat.mjs', ...(process.env.CIRCLEUP_BASE_REF ? ['--base', process.env.CIRCLEUP_BASE_REF] : [])),
    node('scripts/contracts/check-compat.mjs', '--self-test'),
  ],
  secrets: [docker(tools.gitleaks, ['git', '--no-banner', '--redact', '/repo'],
    ['--network', 'none', '-e', 'GIT_CONFIG_COUNT=1', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', 'GIT_CONFIG_VALUE_0=*'])],
  deps: locks.map(lock => python('pip-audit', '--disable-pip', '--require-hashes', '--progress-spinner', 'off', '-r', lock,
    // Pillow, only in Media: the fault is in ImageMath, which Media never loads (guarded by its tests/test_images.py).
    // No release has a fix yet. Remove this exception as soon as Pillow releases one.
    ...(lock === 'services/media-svc/requirements.lock.txt' ? ['--ignore-vuln', 'CVE-2026-137940'] : []))),
  images: [['docker', ['run', '--rm', '-v', '/var/run/docker.sock:/var/run/docker.sock:ro', '--entrypoint', 'sh', tools.trivy,
    '-c', `for n in 1 2 3; do trivy image --quiet --download-db-only && break; sleep 5; done; status=0; for i in ${images.join(' ')}; do echo "== $i"; ${trivy} $i || status=1; done; exit $status`]]],
};

const chosen = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(checks);
const unknown = chosen.filter(name => !checks[name]);
if (unknown.length) {
  console.error(`unknown checks: ${unknown.join(', ')}; choose from ${Object.keys(checks).join(', ')}`);
  process.exit(2);
}
// Build the shared tool image once, before the checks that use it start together.
if (chosen.some(name => ['lint', 'types', 'deps', 'contracts'].includes(name))) {
  const built = spawnSync(process.execPath, ['scripts/ci/python.mjs', 'python', '--version'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  if (built.status !== 0) process.exit(1);
}
const jobs = chosen.flatMap(name => checks[name].map(([command, args]) => ({ name, command, args })));
const results = [];
// Four at a time keeps a laptop usable.
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { name, command, args } = job;
    results.push(await new Promise(resolve => {
      const child = spawn(command, args, { cwd: root });
      let output = '';
      child.stdout.on('data', d => { output += d; });
      child.stderr.on('data', d => { output += d; });
      child.on('error', error => resolve({ name, status: 1, output: String(error) }));
      child.on('close', status => resolve({ name, status, output: output.trim() }));
    }));
  }
}));
for (const { name, status, output } of results) if (status !== 0) console.log(`\n--- ${name} ---\n${output}`);
for (const name of chosen) console.log(`${results.some(r => r.name === name && r.status !== 0) ? 'FAIL' : 'PASS'}: ${name}`);
process.exit(results.some(r => r.status !== 0) ? 1 : 0);
