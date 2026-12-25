import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate, createPrivateKey, createPublicKey, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const identities = JSON.parse(fs.readFileSync(path.join(root, 'infra/pki/identities.json')));
export const directory = path.join(root, 'infra/compose/secrets/pki');
const authority = path.join(directory, 'authority');
const runtime = path.join(directory, 'runtime');
const openssl = process.env.OPENSSL_BIN || (process.platform === 'win32'
  ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');

function protectDirectory(target) {
  if (process.platform !== 'win32') return;
  const owner = execFileSync('whoami.exe', [], { encoding: 'utf8' }).trim();
  // Protect new secret material before OpenSSL writes it. Do not change the
  // enclosing directory or any pre-existing database/broker passwords.
  execFileSync('icacls.exe', [target, '/inheritance:r', '/grant:r', `${owner}:(OI)(CI)F`], { stdio: 'pipe' });
}

function ssl(args) {
  // Never forward OpenSSL output: failures can contain private filesystem details.
  try { return execFileSync(openssl, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch { throw new Error(`OpenSSL ${args[0]} failed; existing PKI material preserved.`); }
}

/** Check every certificate of `names`, and that the manifest records it. */
function validate(names = identities) {
  const ca = new X509Certificate(fs.readFileSync(path.join(runtime, 'ca.crt')));
  assert.ok(ca.ca && ca.verify(ca.publicKey), 'Invalid development CA');
  const publicKeys = new Set();
  for (const name of names) {
    const certPath = path.join(runtime, name, 'tls.crt');
    const keyPath = path.join(runtime, name, 'tls.key');
    const cert = new X509Certificate(fs.readFileSync(certPath));
    assert.ok(!cert.ca && cert.verify(ca.publicKey), `${name}: issuer verification failed`);
    for (const host of [name, ...localNames[name] ?? []]) assert.equal(cert.checkHost(host), host, `${name}: DNS identity mismatch`);
    assert.ok(cert.subjectAltName.split(', ').includes(`URI:spiffe://circleup.local/${name}`), `${name}: URI identity mismatch`);
    assert.ok(cert.keyUsage.includes('1.3.6.1.5.5.7.3.1') && cert.keyUsage.includes('1.3.6.1.5.5.7.3.2'), `${name}: missing TLS usage`);
    const publicKey = createPublicKey(createPrivateKey(fs.readFileSync(keyPath))).export({ type: 'spki', format: 'der' });
    assert.ok(publicKey.equals(cert.publicKey.export({ type: 'spki', format: 'der' })), `${name}: certificate/key mismatch`);
    assert.ok(!publicKeys.has(publicKey.toString('base64')), `${name}: reused private key`);
    publicKeys.add(publicKey.toString('base64'));
    // OpenSSL checks constraints, chain, validity and both TLS purposes.
    for (const purpose of ['sslserver', 'sslclient']) {
      ssl(['verify', '-x509_strict', '-CAfile', path.join(runtime, 'ca.crt'), '-purpose', purpose, '-verify_hostname', name, certPath]);
    }
    console.log(`PASS: ${name}: unique key, trusted chain, validity, DNS/URI and server/client usage`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json')));
  assert.equal(manifest.caFingerprint, ca.fingerprint256, 'CA fingerprint changed');
  for (const name of names) {
    const cert = new X509Certificate(fs.readFileSync(path.join(runtime, name, 'tls.crt')));
    assert.equal(manifest.certificates[name].fingerprint, cert.fingerprint256, `${name}: manifest mismatch`);
  }
  console.log('PASS: public manifest matches runtime certificates');
}

/** Names besides its own under which this computer's browsers and apps reach a workload. */
const localNames = { livekit: ['localhost', 'livekit.localhost'] };

/** Create one key and CA-signed certificate in `runtimeDir`; returns its public manifest entry. */
function issue(name, runtimeDir, work, authorityDir, caCert) {
  const serviceDir = path.join(runtimeDir, name);
  fs.mkdirSync(serviceDir, { mode: 0o700 });
  const key = path.join(serviceDir, 'tls.key');
  const cert = path.join(serviceDir, 'tls.crt');
  const csr = path.join(work, `${name}.csr`);
  const extensions = path.join(work, `${name}.ext`);
  fs.writeFileSync(extensions, `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth,clientAuth\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\nsubjectAltName=${[name, ...localNames[name] ?? []].map(host => `DNS:${host}`).join(',')},URI:spiffe://circleup.local/${name}\n`, { mode: 0o600 });
  ssl(['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', csr, '-subj', `/CN=${name}`]);
  ssl(['x509', '-req', '-in', csr, '-CA', caCert, '-CAkey', path.join(authorityDir, 'ca.key'), '-passin', `file:${path.join(authorityDir, 'ca.pass')}`,
    '-set_serial', `0x${randomBytes(16).toString('hex')}`, '-days', '30', '-sha256', '-extfile', extensions, '-out', cert]);
  fs.chmodSync(key, 0o600);
  fs.unlinkSync(csr);
  fs.unlinkSync(extensions);
  const parsed = new X509Certificate(fs.readFileSync(cert));
  return { fingerprint: parsed.fingerprint256, expires: parsed.validTo };
}

/**
 * Add certificates for identities that have none yet. Existing keys, certificates and the CA are never written.
 * Each folder appears complete or not at all, and the manifest is written first, so an interrupted run can be repeated.
 */
function addMissing() {
  const missing = identities.filter(name => !fs.existsSync(path.join(runtime, name)));
  validate(identities.filter(name => !missing.includes(name)));
  if (!missing.length) {
    console.log('Existing PKI preserved; no key or certificate overwritten.');
    return;
  }
  assert.ok(['ca.key', 'ca.pass'].every(file => fs.existsSync(path.join(authority, file))),
    `No certificate for ${missing.join(', ')}, and the CA key is not in this checkout. Issue them where the CA key is kept.`);
  const temporary = fs.mkdtempSync(path.join(directory, '.issue-'));
  try {
    protectDirectory(temporary);
    const manifestPath = path.join(directory, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath));
    for (const name of missing) manifest.certificates[name] = issue(name, temporary, temporary, authority, path.join(runtime, 'ca.crt'));
    const next = path.join(temporary, 'manifest.json');
    fs.writeFileSync(next, JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(next, manifestPath);
    for (const name of missing) fs.renameSync(path.join(temporary, name), path.join(runtime, name));
  } finally {
    fs.rmSync(temporary, { recursive: true });
  }
  validate(missing);
  console.log(`Added certificates for ${missing.join(', ')}; every existing key and certificate preserved.`);
}

function generate() {
  execFileSync('git', ['check-ignore', '--quiet', 'infra/compose/secrets/pki/probe'], { cwd: root });
  assert.equal(execFileSync('git', ['ls-files', '--', 'infra/compose/secrets'], { cwd: root, encoding: 'utf8' }).trim(), '', 'Secret material must not be tracked');
  if (fs.existsSync(directory)) {
    addMissing();
    return;
  }
  fs.mkdirSync(path.dirname(directory), { recursive: true, mode: 0o700 });
  const temporary = fs.mkdtempSync(path.join(path.dirname(directory), '.pki-'));
  try {
    protectDirectory(temporary);
    const caDir = path.join(temporary, 'authority');
    const runtimeDir = path.join(temporary, 'runtime');
    fs.mkdirSync(caDir, { mode: 0o700 });
    fs.mkdirSync(runtimeDir, { mode: 0o700 });
    const pass = path.join(caDir, 'ca.pass');
    fs.writeFileSync(pass, randomBytes(48).toString('hex'), { mode: 0o600, flag: 'wx' });
    const caKey = path.join(caDir, 'ca.key');
    const caCert = path.join(runtimeDir, 'ca.crt');
    ssl(['genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:3072', '-aes-256-cbc', '-pass', `file:${pass}`, '-out', caKey]);
    ssl(['req', '-x509', '-new', '-key', caKey, '-passin', `file:${pass}`, '-sha256', '-days', '365',
      '-subj', '/CN=CircleUp Offline Development CA', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
      '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-addext', 'subjectKeyIdentifier=hash',
      '-addext', 'authorityKeyIdentifier=keyid:always', '-out', caCert]);
    const manifest = { purpose: 'LOCAL DEVELOPMENT ONLY', caFingerprint: new X509Certificate(fs.readFileSync(caCert)).fingerprint256, certificates: {} };
    for (const name of identities) {
      manifest.certificates[name] = issue(name, runtimeDir, caDir, caDir, caCert);
    }
    // Separate untrusted test credentials never share the real development CA.
    const fixtures = path.join(temporary, 'fixtures');
    fs.mkdirSync(fixtures, { mode: 0o700 });
    ssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=untrusted-test-client',
      '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=clientAuth',
      '-keyout', path.join(fixtures, 'untrusted.key'), '-out', path.join(fixtures, 'untrusted.crt')]);
    fs.chmodSync(path.join(fixtures, 'untrusted.key'), 0o600);
    fs.chmodSync(caKey, 0o600);
    fs.writeFileSync(path.join(temporary, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(temporary, directory);
  } finally {
    if (fs.existsSync(temporary)) {
      assert.ok(fs.realpathSync(temporary).startsWith(fs.realpathSync(path.dirname(directory)) + path.sep));
      fs.rmSync(temporary, { recursive: true });
    }
  }
  validate();
  console.log('PKI created under ignored secrets/pki. Authority key/passphrase are never runtime mounts.');
}

const command = process.argv[2];
if (command === 'generate') generate();
else if (command === 'validate') validate();
else throw new Error('Usage: node scripts/infra/pki.mjs generate|validate');
