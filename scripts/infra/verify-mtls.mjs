import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const services = ['identity-svc', 'group-svc', 'expense-svc', 'location-svc', 'media-svc', 'call-svc', 'event-svc', 'notification-svc'];
const project = 'circleup-mtls';
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/mtls-test.yaml')];
// File-backed Compose secrets retain host ownership. With all capabilities
// dropped, even container root cannot read a runner-owned 0600 private key.
const probeUser = `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;
const environment = {
  ...process.env,
  CIRCLEUP_MTLS_UID: String(process.getuid?.() ?? 0),
  CIRCLEUP_MTLS_GID: String(process.getgid?.() ?? 0),
};
function run(args) {
  const result = spawnSync('docker', args, { cwd: root, env: environment, encoding: 'utf8', timeout: 120_000 });
  if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr || result.stdout || 'Docker failed');
  return result.stdout.trim();
}

const model = JSON.parse(run([...compose, 'config', '--format', 'json']));
assert.equal(model.name, project);
assert.equal(model.networks.svc_net.internal, true);
for (const [name, service] of Object.entries(model.services)) {
  assert.equal(service.user, probeUser, `${name}: must run as the secret-file owner`);
  assert.ok(!service.ports?.length, `${name}: must not publish host ports`);
  assert.deepEqual(Object.keys(service.networks), ['svc_net']);
  for (const mount of service.secrets) {
    const file = model.secrets[mount.source].file;
    assert.ok(!file.includes('authority'), 'CA signing credentials must never be mounted');
    assert.ok(fs.existsSync(file), 'Run pki.mjs generate first');
  }
  if (name !== 'client') {
    assert.deepEqual(service.secrets.map(s => s.source).sort(), ['ca_cert', `${name}_cert`, `${name}_key`].sort(), `${name}: unexpected secret access`);
  }
}
assert.equal(run([...compose, 'ps', '-aq']), '', 'Existing probe containers found: inspect them before rerunning');
let started = false;
try {
  started = true;
  run([...compose, 'up', '-d', '--pull', 'never', '--wait', '--wait-timeout', '45', ...services]);
  for (const name of services) {
    const id = run([...compose, 'ps', '--all', '-q', name]);
    assert.ok(id, `${name}: probe container was not created`);
    const detail = JSON.parse(run(['inspect', id]))[0];
    assert.equal(detail.State.Health?.Status, 'healthy', `${name}: probe did not become ready`);
    assert.equal(detail.Config.User, probeUser, `${name}: unexpected runtime user`);
    assert.deepEqual(Object.keys(detail.NetworkSettings.Networks), [`${project}_svc_net`]);
    assert.ok(!Object.values(detail.NetworkSettings.Ports || {}).some(p => p?.length));
    assert.ok(detail.HostConfig.ReadonlyRootfs);
    const secrets = detail.Mounts.filter(m => m.Destination.startsWith('/run/secrets/'));
    assert.equal(secrets.length, 3);
    assert.ok(secrets.every(m => !m.RW && !m.Source.includes('authority')));
    assert.ok(secrets.some(m => m.Destination === '/run/secrets/tls.key' && m.Source.replaceAll('\\', '/').includes(`/runtime/${name}/`)));
    console.log(`PASS: ${name}: only its own key/certificate and public CA mounted read-only; private network and no host ports`);
  }
  console.log(run([...compose, 'run', '--rm', '--no-deps', '-T', 'client']));
} catch (error) {
  // These isolated probes never log credentials. Capture their status/startup
  // errors before cleanup so a failed server isn't hidden by an empty ps result.
  for (const args of [
    [...compose, 'ps', '--all'],
    [...compose, 'logs', '--no-color', '--tail', '30', ...services],
  ]) {
    try { console.error(run(args)); }
    catch { console.error('Could not collect isolated mTLS probe diagnostics.'); }
  }
  throw error;
} finally {
  if (started) {
    // This exact isolated project contains no volumes or application/data services.
    run([...compose, 'down', '--timeout', '5']);
    console.log('PASS: isolated mTLS probe containers/network removed; development data untouched');
  }
}
