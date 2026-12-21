import { randomBytes, createPrivateKey, createPublicKey, X509Certificate } from 'node:crypto';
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

// Exclusive creation preserves existing passwords. Raw ASCII avoids the CRLF/BOM
// produced by some Windows text writers; validation never prints the password.
for (const service of ['postgres', 'redis', 'rabbitmq']) {
  const target = path.join(secrets, `${service}_password.txt`);
  if (!fs.existsSync(target)) {
    fs.writeFileSync(target, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  }
  const content = fs.readFileSync(target);
  if (content.length !== 64 || !/^[0-9a-f]{64}$/.test(content.toString('utf8'))) {
    throw new Error(`${service}: password must be exactly 64 lowercase hex bytes, without CR/LF/BOM; existing file unchanged.`);
  }
  console.log(`PASS: ${service} password format; existing credentials preserved`);
}

const cert = path.join(secrets, 'rabbitmq-server.crt');
const key = path.join(secrets, 'rabbitmq-server.key');
if (fs.existsSync(cert) !== fs.existsSync(key)) {
  throw new Error('Incomplete RabbitMQ certificate/key pair; existing material was not replaced.');
}

// Only a self-signed server certificate is generated here: no CA private key or
// client certificates. CU-011 will replace this explicit local trust anchor.
if (!fs.existsSync(cert)) {
  const openssl = process.env.OPENSSL_BIN || (process.platform === 'win32'
    ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
  const temporary = fs.mkdtempSync(path.join(secrets, '.tls-'));
  try {
    execFileSync(openssl, [
      'req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-sha256', '-days', '30',
      '-subj', '/CN=rabbitmq', '-addext', 'subjectAltName=DNS:rabbitmq',
      '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth',
      '-keyout', path.join(temporary, 'server.key'), '-out', path.join(temporary, 'server.crt'),
    ], { stdio: 'pipe' });
    // Exclusive copies refuse an existing target even if another setup ran meanwhile.
    fs.copyFileSync(path.join(temporary, 'server.key'), key, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(key, 0o600);
    fs.copyFileSync(path.join(temporary, 'server.crt'), cert, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(cert, 0o600);
  } finally {
    if (!fs.realpathSync(temporary).startsWith(fs.realpathSync(secrets) + path.sep)) {
      throw new Error('Refusing to remove a temporary certificate directory outside secrets.');
    }
    fs.rmSync(temporary, { recursive: true });
  }
}

const certificate = new X509Certificate(fs.readFileSync(cert));
const publicFromKey = createPublicKey(createPrivateKey(fs.readFileSync(key))).export({ type: 'spki', format: 'der' });
const publicFromCert = certificate.publicKey.export({ type: 'spki', format: 'der' });
if (!publicFromKey.equals(publicFromCert) || certificate.ca || !certificate.checkHost('rabbitmq')
    || !certificate.verify(certificate.publicKey)
    || Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) <= Date.now()) {
  throw new Error('RabbitMQ local certificate is invalid, expired, or does not match its key/hostname; no rotation performed.');
}
console.log('PASS: RabbitMQ server certificate, hostname, validity and key match; no credentials printed');
