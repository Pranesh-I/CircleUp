#!/usr/bin/env node
// CU-053: adding identities to an existing PKI never changes what is already there.
//
// Works on a copy of pki.mjs in a temporary Git repository. This checkout's own certificates are not read.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'circleup-pki-'));
const pki = path.join(copy, 'infra/compose/secrets/pki');
const pass = message => console.log(`PASS: ${message}`);
const names = list => fs.writeFileSync(path.join(copy, 'infra/pki/identities.json'), JSON.stringify(list));
const run = command => spawnSync(process.execPath, [path.join(copy, 'scripts/infra/pki.mjs'), command], { cwd: copy, encoding: 'utf8' });
function generate() {
  const result = run('generate');
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
/** Content hash and modification time of every file except the public manifest. */
const files = () => Object.fromEntries(fs.readdirSync(pki, { recursive: true }).map(String).sort()
  .map(name => [name, path.join(pki, name)]).filter(([name, file]) => name !== 'manifest.json' && fs.statSync(file).isFile())
  .map(([name, file]) => [name, `${createHash('sha256').update(fs.readFileSync(file)).digest('hex')} ${fs.statSync(file).mtimeMs}`]));
const kept = before => {
  const now = files();
  for (const [name, state] of Object.entries(before)) assert.equal(now[name], state, `${name} changed`);
  return Object.keys(now).filter(name => !(name in before)).map(name => name.replaceAll('\\', '/'));
};

try {
  for (const file of ['scripts/infra/pki.mjs', '.gitignore']) {
    fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
    fs.copyFileSync(path.join(root, file), path.join(copy, file));
  }
  fs.mkdirSync(path.join(copy, 'infra/pki'), { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: copy }).status, 0);

  names(['one', 'two']);
  generate();
  const first = files();
  generate();
  assert.deepEqual(files(), first);
  pass('a second run changes nothing');

  names(['one', 'two', 'three', 'four']);
  assert.notEqual(run('validate').status, 0, 'a missing certificate must not validate');
  assert.match(generate(), /Added certificates for three, four/);
  const added = ['runtime/four/tls.crt', 'runtime/four/tls.key', 'runtime/three/tls.crt', 'runtime/three/tls.key'];
  assert.deepEqual(kept(first).sort(), added);
  assert.equal(run('validate').status, 0);
  const second = files();
  generate();
  assert.deepEqual(files(), second);
  pass('new identities get certificates from the same CA; the CA, keys and certificates that existed are unchanged');

  fs.rmSync(path.join(pki, 'runtime/three'), { recursive: true }); // as after a run that stopped early
  const interrupted = files();
  generate();
  assert.deepEqual(kept(interrupted).sort(), added.slice(2));
  pass('a run that stopped early can be repeated');

  const key = path.join(pki, 'runtime/one/tls.key'), content = fs.readFileSync(key);
  fs.rmSync(key);
  const damaged = files();
  assert.notEqual(run('generate').status, 0);
  assert.deepEqual(files(), damaged);
  fs.writeFileSync(key, content);
  pass('a damaged identity is reported and never replaced');

  names(['one', 'two', 'three', 'four', 'five']);
  fs.renameSync(path.join(pki, 'authority/ca.key'), path.join(copy, 'ca.key'));
  const offline = files(), refused = run('generate');
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /No certificate for five, and the CA key is not in this checkout/);
  assert.deepEqual(files(), offline);
  pass('without the CA key nothing is written, and the message names the missing identity');
} finally {
  fs.rmSync(copy, { recursive: true });
}
