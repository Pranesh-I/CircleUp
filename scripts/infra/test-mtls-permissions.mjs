import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const image = 'python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e';
const volume = `circleup-mtls-permissions-${randomUUID()}`;
function run(args) {
  const result = spawnSync('docker', args, { cwd: root, encoding: 'utf8', timeout: 60_000 });
  if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr || result.stdout || 'Docker failed');
  return result.stdout.trim();
}

// A Linux volume reproduces the runner's POSIX permissions even on Windows.
// Copy only one leaf certificate/key, never the CA's signing credentials.
run(['volume', 'create', volume]);
try {
  run(['run', '--rm', '--network', 'none',
    '--mount', `type=bind,src=${path.join(root, 'infra/compose/secrets/pki/runtime/identity-svc')},dst=/source,readonly`,
    '--mount', `type=volume,src=${volume},dst=/fixture`,
    image, 'python', '-B', '-c', `
import os, shutil
for name, mode in [('tls.crt', 0o644), ('tls.key', 0o600)]:
    target = '/fixture/' + name
    shutil.copyfile('/source/' + name, target)
    os.chown(target, 1001, 1001)
    os.chmod(target, mode)
`]);
  const base = ['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges:true', '--mount', `type=volume,src=${volume},dst=/fixture,readonly`];
  const setup = `
import os, ssl, stat
key = os.stat('/fixture/tls.key')
assert key.st_uid == 1001 and stat.S_IMODE(key.st_mode) == 0o600
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
`;
  assert.equal(run([...base, '--user', '0:0', image, 'python', '-B', '-c', setup + `
try:
    context.load_cert_chain('/fixture/tls.crt', '/fixture/tls.key')
except PermissionError:
    print('PASS: capability-free root cannot read a runner-owned 0600 key (CI regression reproduced)')
else:
    raise AssertionError('Permission regression fixture unexpectedly readable')
`]), 'PASS: capability-free root cannot read a runner-owned 0600 key (CI regression reproduced)');
  console.log('PASS: capability-free root cannot read a runner-owned 0600 key (CI regression reproduced)');
  console.log(run([...base, '--user', '1001:1001', image, 'python', '-B', '-c', setup + `
context.load_cert_chain('/fixture/tls.crt', '/fixture/tls.key')
print('PASS: matching non-root UID loads the TLS key with 0600 permissions and all capabilities dropped')
`]));
} finally {
  run(['volume', 'rm', volume]);
}
