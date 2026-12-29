#!/usr/bin/env node
// Fail on breaking protobuf or OpenAPI changes against a base branch.
//
// Usage: node scripts/contracts/check-compat.mjs [--base <git ref>]   default origin/release/v1.0.0
//        node scripts/contracts/check-compat.mjs --self-test          prove that breakage is detected
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { buf, oasdiff } = JSON.parse(fs.readFileSync(path.join(root, 'scripts/ci/tools.json'), 'utf8'));
const OPENAPI = 'gateway/openapi/openapi.v1.json';
// Single changes that somebody approved although they count as breaking, one a line: method, path and the words of the tool.
// Everything else still fails. See docs/contract-coverage.md.
const ACCEPTED = 'scripts/contracts/accepted-changes.txt';
const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'origin/release/v1.0.0';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'circleup-contracts-'));
fs.chmodSync(temp, 0o755); // the tool images may run as another user

function git(...rest) {
  const result = spawnSync('git', rest, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout;
}
function tool(image, mounts, command) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['run', '--rm', '--network', 'none', '--read-only', '--tmpfs', '/tmp', '-e', 'HOME=/tmp',
      ...mounts.flatMap(([from, to]) => ['-v', `${from}:${to}:ro`]), image, ...command]);
    let output = '';
    child.stdout.on('data', d => { output += d; });
    child.stderr.on('data', d => { output += d; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, output: output.trim() }));
  });
}
/** Compare two snapshot folders that contain proto/ and the OpenAPI file. */
async function compare(before, after) {
  const [proto, openapi] = await Promise.all([
    tool(buf, [[path.join(after, 'proto'), '/after'], [path.join(before, 'proto'), '/before']],
      ['breaking', '/after', '--against', '/before']),
    tool(oasdiff, [[after, '/after'], [before, '/before'], [path.join(root, ACCEPTED), '/accepted.txt']],
      ['breaking', `/before/${OPENAPI}`, `/after/${OPENAPI}`, '--fail-on', 'ERR', '--err-ignore', '/accepted.txt']),
  ]);
  return { protobuf: proto, OpenAPI: openapi };
}
function snapshot(ref, folder) {
  for (const file of git('ls-tree', '-r', '--name-only', ref, '--', 'proto', OPENAPI).split('\n').filter(Boolean)) {
    const target = path.join(folder, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, git('show', `${ref}:${file}`));
  }
  return fs.existsSync(path.join(folder, OPENAPI));
}

let failed = false;
try {
  if (args.includes('--self-test')) {
    const broken = path.join(temp, 'broken');
    fs.cpSync(path.join(root, 'proto'), path.join(broken, 'proto'), { recursive: true });
    const event = path.join(broken, 'proto/circleup/event/v1/event.proto');
    const source = fs.readFileSync(event, 'utf8');
    fs.writeFileSync(event, source.replace(/message Rsvp \{\r?\n  string account_id = 1;/, 'message Rsvp {\n  int32 account_id = 1;'));
    if (fs.readFileSync(event, 'utf8') === source) throw new Error('self-test mutation did not apply');
    const document = JSON.parse(fs.readFileSync(path.join(root, OPENAPI), 'utf8'));
    delete document.paths['/v1/groups/{groupId}/events'].get;
    fs.mkdirSync(path.join(broken, path.dirname(OPENAPI)), { recursive: true });
    fs.writeFileSync(path.join(broken, OPENAPI), JSON.stringify(document));
    const [same, changed] = await Promise.all([compare(root, root), compare(root, broken)]);
    for (const [name, result] of Object.entries(same)) if (result.status !== 0) throw new Error(`${name}: identical contracts reported as breaking\n${result.output}`);
    for (const [name, result] of Object.entries(changed)) {
      if (result.status === 0 || !/account_id|\/events/.test(result.output)) throw new Error(`${name}: breaking change not detected\n${result.output}`);
      console.log(`PASS: ${name}: a breaking change is detected and identical contracts are accepted`);
    }
  } else {
    git('rev-parse', '--verify', `${base}^{commit}`);
    if (!snapshot(base, temp)) {
      console.log(`PASS: ${base} has no published contracts yet; nothing to compare`);
    } else {
      for (const [name, result] of Object.entries(await compare(temp, root))) {
        failed ||= result.status !== 0;
        console.log(`${result.status === 0 ? 'PASS' : 'FAIL'}: ${name} compared with ${base}${result.status === 0 ? '' : `\n${result.output}`}`);
      }
    }
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true }); // created above
}
process.exit(failed ? 1 : 0);
