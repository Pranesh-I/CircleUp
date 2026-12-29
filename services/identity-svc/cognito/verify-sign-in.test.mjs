// The parts of verify-sign-in.mjs that work without Cognito.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import { checkIdToken, tamper, waitForCode } from './verify-sign-in.mjs';

const freePort = () => new Promise(resolve => {
  const server = net.createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});
const get = (host, port, path) => new Promise((resolve, reject) => {
  http.get({ host, port, path, agent: false }, r => { r.resume(); r.on('end', () => resolve(r.statusCode)); }).on('error', reject);
});
/** Start waiting, run `visit` when the server listens, and return the outcome. */
async function during(visit, options = {}) {
  const port = await freePort();
  let visited;
  const waiting = waitForCode({
    redirect: `http://localhost:${port}/auth/callback`, state: 'good', timeoutMs: 5000, ...options,
    onReady: () => { visited = visit(port); visited.catch(() => {}); },
  });
  const [outcome] = await Promise.allSettled([waiting]);
  await visited;
  await assert.rejects(get('127.0.0.1', port, '/'), { code: 'ECONNREFUSED' }, 'the server stops afterwards');
  return outcome;
}

for (const host of ['127.0.0.1', '::1']) {
  test(`the callback works on ${host}`, async () => {
    const outcome = await during(async port => assert.equal(await get(host, port, '/auth/callback?state=good&code=c1'), 200));
    assert.equal(outcome.value, 'c1');
  });
}

test('a wrong state or path is refused and does not end the wait', async () => {
  const outcome = await during(async port => {
    assert.equal(await get('127.0.0.1', port, '/favicon.ico'), 404);
    assert.equal(await get('127.0.0.1', port, '/auth/callback?state=old&code=evil'), 400);
    assert.equal(await get('127.0.0.1', port, '/auth/callback?state=old&error=access_denied'), 400);
    assert.equal(await get('127.0.0.1', port, '/auth/callback?state=good&code=c2'), 200);
  });
  assert.equal(outcome.value, 'c2');
});

test('an error from Cognito, a missing code and the time limit end with a message', async () => {
  const visit = query => port => get('127.0.0.1', port, `/auth/callback?state=good${query}`);
  assert.match((await during(visit('&error=access_denied'))).reason.message, /access_denied/);
  assert.match((await during(visit(''))).reason.message, /no code/);
  assert.match((await during(async () => {}, { timeoutMs: 50 })).reason.message, /time limit/);
});

test('a port in use is explained', async () => {
  const busy = net.createServer();
  await new Promise(resolve => { busy.listen(0, '127.0.0.1', resolve); });
  await assert.rejects(waitForCode({ redirect: `http://localhost:${busy.address().port}/x`, state: 's' }), /in use/);
  busy.close();
});

test('an ID token is checked completely', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }];
  const expected = { keys, issuer: 'https://issuer', clientId: 'web', nonce: 'n' };
  const good = { iss: 'https://issuer', aud: 'web', nonce: 'n', token_use: 'id', exp: Date.now() / 1000 + 60, sub: 's' };
  const token = (changes = {}, header = {}) => {
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const signed = `${part({ alg: 'RS256', kid: 'k1', ...header })}.${part({ ...good, ...changes })}`;
    return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`;
  };
  assert.equal(checkIdToken(token(), expected).sub, 's');
  for (const [name, value] of Object.entries({ iss: 'x', aud: 'x', nonce: 'x', token_use: 'access', exp: 1 })) {
    assert.throws(() => checkIdToken(token({ [name]: value }), expected), new RegExp(name));
  }
  assert.throws(() => checkIdToken(tamper(token()), expected), /signature/);
  assert.throws(() => checkIdToken(token({}, { kid: 'k2' }), expected), /unknown key/);
  assert.throws(() => checkIdToken(token({}, { alg: 'none' }), expected), /unknown key/);
});
