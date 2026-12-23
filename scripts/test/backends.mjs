// Disposable Redis and object storage for tests, with the images, configuration, users and permissions of
// Compose. Certificates and passwords are made for one run; nothing here reads infra/compose/secrets.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setUp } from '../infra/object-storage.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const compose = fs.readFileSync(path.join(root, 'infra/compose/compose.yaml'), 'utf8');
const imageOf = name => compose.match(new RegExp(`image: (\\S*${name}[:@]\\S+)`))[1];
const openssl = process.env.OPENSSL_BIN || (process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
const mount = (source, target) => ['--mount', `type=bind,source=${source},target=${target},readonly`];
const passwords = {
  redis: ['redis_password', 'redis_health_password', 'location_svc_redis_password', 'location_worker_redis_password'],
  storage: ['object_storage_password', 'media_svc_storage_password'],
};
/** What tests get: the workloads' own passwords, never the administrators'. */
const forTests = ['ca.crt', 'location_svc_redis_password', 'location_worker_redis_password', 'media_svc_storage_password'];
export const BACKENDS = Object.keys(passwords);

function docker(...args) {
  const result = spawnSync('docker', args, { cwd: root, encoding: 'utf8', timeout: 300_000 });
  if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr || `docker ${args[0]} failed`);
}

function certificates(folder) {
  const ssl = args => execFileSync(openssl, args, { cwd: folder, stdio: 'pipe' });
  const newKey = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
  ssl(['req', '-x509', ...newKey, '-days', '1', '-subj', '/CN=CircleUp disposable test CA', '-keyout', 'ca.key', '-out', 'ca.crt',
    '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign']);
  fs.writeFileSync(path.join(folder, 'ext'), 'basicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectKeyIdentifier=hash\n'
    + 'authorityKeyIdentifier=keyid:always\nsubjectAltName=DNS:redis,DNS:object-storage\n');
  ssl(['req', '-new', ...newKey, '-subj', '/CN=test-backends', '-keyout', 'tls.key', '-out', 'tls.csr']);
  ssl(['x509', '-req', '-in', 'tls.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-set_serial', '2', '-days', '1', '-sha256', '-extfile', 'ext', '-out', 'tls.crt']);
}

const start = {
  redis(id, network, file) {
    docker('run', '-d', '--name', `${id}-redis`, '--network', network, '--network-alias', 'redis', '--memory', '512m',
      '--tmpfs', '/data', '--tmpfs', '/tmp/circleup-redis:rw,noexec,nosuid,size=1m,mode=0700', ...mount(path.join(root, 'infra/compose/runtime'), '/etc/circleup'),
      ...passwords.redis.flatMap(name => mount(file(name), `/run/secrets/${name}`)),
      ...Object.entries({ redis_server_cert: 'tls.crt', redis_server_key: 'tls.key', redis_ca_cert: 'ca.crt' }).flatMap(([target, name]) => mount(file(name), `/run/secrets/${target}`)),
      '--entrypoint', '/bin/sh', imageOf('redis'), '/etc/circleup/redis-entrypoint.sh');
    docker('exec', `${id}-redis`, 'sh', '-c', 'for i in $(seq 60); do /bin/sh /etc/circleup/redis-healthcheck.sh >/dev/null 2>&1 && exit 0; sleep 0.5; done; echo "redis does not answer" >&2; exit 1');
  },
  storage(id, network, file) {
    docker('run', '-d', '--name', `${id}-storage`, '--network', network, '--network-alias', 'object-storage', '--memory', '512m', '--user', '0:0',
      '--read-only', '--cap-drop', 'ALL', ...['CHOWN', 'DAC_OVERRIDE', 'SETGID', 'SETUID', 'SYS_CHROOT'].flatMap(name => ['--cap-add', name]),
      '--volume', '/data', '--tmpfs', '/tmp:rw,noexec,nosuid,size=16m', '--env', 'MINIO_REGION=ap-south-1', ...mount(path.join(root, 'infra/compose/runtime'), '/etc/circleup'),
      ...Object.entries({ object_storage_password: 'object_storage_password', object_storage_server_cert: 'tls.crt', object_storage_server_key: 'tls.key' })
        .flatMap(([target, name]) => mount(file(name), `/run/secrets/${target}`)),
      '--entrypoint', 'sh', imageOf('chainguard/minio'), '/etc/circleup/object-storage-entrypoint.sh');
    setUp(network, Object.fromEntries(['ca.crt', ...passwords.storage].map(name => [name, file(name)])));
  },
};

/**
 * Start `names` on the Docker network `network`. `options` go to the `docker run` of the tests: addresses in the
 * environment, passwords as files. `stop` removes everything, also after a failed start.
 */
export function backends(names, { id, network }) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'circleup-backends-'));
  const file = name => path.join(folder, name), client = file('client');
  return {
    start() {
      certificates(folder);
      for (const name of Object.values(passwords).flat()) fs.writeFileSync(file(name), randomBytes(32).toString('hex'), { mode: 0o600 });
      // The tests run as another user, which must be able to read these copies; the folder around them is private.
      fs.mkdirSync(client);
      for (const name of forTests) {
        fs.copyFileSync(file(name), path.join(client, name));
        fs.chmodSync(path.join(client, name), 0o644);
      }
      for (const name of names) {
        try {
          start[name](id, network, file);
        } catch (error) {
          const log = spawnSync('docker', ['logs', '--tail', '15', `${id}-${name}`], { encoding: 'utf8' });
          throw new Error(`${name} did not start: ${error.message}\n${log.stdout}${log.stderr}`, { cause: error });
        }
      }
    },
    options: [...mount(client, '/run/test-backends'), '-e', 'CIRCLEUP_TEST_BACKEND_FILES=/run/test-backends',
      ...(names.includes('redis') ? ['-e', 'CIRCLEUP_TEST_REDIS_HOST=redis'] : []),
      ...(names.includes('storage') ? ['-e', 'CIRCLEUP_TEST_STORAGE=https://object-storage:9000'] : [])],
    stop() {
      for (const name of names) spawnSync('docker', ['rm', '-f', '-v', `${id}-${name}`]);
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}
