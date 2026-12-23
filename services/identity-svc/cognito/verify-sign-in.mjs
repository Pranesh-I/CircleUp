#!/usr/bin/env node
// Sign in to the real Cognito and check that the running CircleUp stack accepts the token (CU-020).
//
//   node services/identity-svc/cognito/verify-sign-in.mjs               sign in and check the tokens
//   node services/identity-svc/cognito/verify-sign-in.mjs --register    then register with an invitation
//        ... --grant-admin                                              then make that account a platform administrator
//
// Needs the stack from docs/identity.md, and port 3000 free. The gateway is private, so requests run
// inside its container, over TLS checked against the CircleUp CA. Tokens and the invitation stay in
// memory and go to the container through stdin. They are never printed, stored or put in a command line.
import { spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const REDIRECT = 'http://localhost:3000/auth/callback';
const SIGN_IN_MINUTES = 5;
const secret = () => randomBytes(32).toString('base64url');

/**
 * Wait for the redirect from Cognito. "localhost" can mean 127.0.0.1 or ::1, and a browser may choose
 * either, so both are served. Requests with a wrong state are refused and do not end the wait.
 */
export async function waitForCode({ redirect = REDIRECT, state, timeoutMs = SIGN_IN_MINUTES * 60_000, onReady = () => {} }) {
  const { port, pathname } = new URL(redirect);
  const servers = [];
  let settle;
  const outcome = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  outcome.catch(() => {}); // handled below, also if it comes before the await
  const answer = (response, status, text) => {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
    response.end(text);
  };
  const handler = (request, response) => {
    const url = new URL(request.url, redirect);
    if (request.method !== 'GET' || url.pathname !== pathname) return answer(response, 404, 'Not found');
    if (url.searchParams.get('state') !== state) return answer(response, 400, 'This sign-in was not started by the running test. Use the newest link.');
    const failure = url.searchParams.get('error');
    const code = url.searchParams.get('code');
    if (failure || !code) {
      answer(response, 400, 'Cognito refused the sign-in. See the terminal.');
      return settle.reject(new Error(`Cognito refused the sign-in: ${(failure ?? 'no code').replace(/[^\w -]/g, '').slice(0, 60)}`));
    }
    answer(response, 200, 'Signed in. The results are in the terminal. You can close this tab.');
    return settle.resolve(code);
  };
  const listen = host => new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once('error', error => {
      if (host === '::1' && ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code)) return resolve(); // no IPv6 here
      return reject(error.code === 'EADDRINUSE'
        ? new Error(`port ${port} on ${host} is in use; stop the web app or an older test first`) : error);
    });
    server.listen(Number(port), host, () => { servers.push(server); resolve(); });
  });
  const timer = setTimeout(() => settle.reject(new Error('nobody signed in before the time limit')), timeoutMs);
  try {
    await listen('127.0.0.1');
    await listen('::1');
    onReady();
    return await outcome;
  } finally {
    clearTimeout(timer);
    for (const server of servers) server.close();
  }
}

/** The claims of an ID token, after checking signature, issuer, client, nonce, type and expiry. */
export function checkIdToken(token, { keys, issuer, clientId, nonce, now = Date.now() / 1000 }) {
  const [head, body, signature] = token.split('.');
  const header = JSON.parse(Buffer.from(head, 'base64url'));
  const jwk = keys.find(k => k.kid === header.kid && k.kty === 'RSA');
  if (header.alg !== 'RS256' || !jwk) throw new Error('the ID token has an unknown key');
  if (!verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature, 'base64url'))) {
    throw new Error('the ID token has a wrong signature');
  }
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  const wrong = Object.entries({ iss: issuer, aud: clientId, nonce, token_use: 'id' }).filter(([k, v]) => claims[k] !== v).map(([k]) => k);
  if (!(claims.exp > now)) wrong.push('exp');
  if (wrong.length) throw new Error(`the ID token has wrong claims: ${wrong.join(', ')}`);
  return claims;
}

/** The same token with another signature. */
export function tamper(token) {
  const at = token.lastIndexOf('.') + 10;
  return token.slice(0, at) + (token[at] === 'A' ? 'B' : 'A') + token.slice(at + 1);
}

const REQUEST = `
import json, ssl, sys, urllib.error, urllib.request
context = ssl.create_default_context(cafile="/run/secrets/ca.crt")
results = []
for r in json.load(sys.stdin):
    headers = {"Content-Type": "application/json"}
    if r.get("token"): headers["Authorization"] = "Bearer " + r["token"]
    if r.get("key"): headers["Idempotency-Key"] = r["key"]
    data = json.dumps(r["body"]).encode() if "body" in r else None
    request = urllib.request.Request("https://api-gateway:8080" + r["path"], data, headers, method=r["method"])
    try:
        with urllib.request.urlopen(request, context=context, timeout=30) as reply:
            results.append({"status": reply.status, "body": json.load(reply)})
    except urllib.error.HTTPError as error:
        results.append({"status": error.code, "body": json.load(error)})
print(json.dumps(results))
`;
const COMPOSE = ['compose', '--env-file', '.env', '-f', 'infra/compose/compose.yaml', '--profile', 'services', 'exec', '-T'];

function docker(args, input = '') {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { cwd: root, timeout: 90_000 });
    let output = '', errors = '';
    child.stdout.on('data', d => { output += d; });
    child.stderr.on('data', d => { errors += d; });
    child.on('error', reject);
    // The error text of the container program is safe: its input is never part of a traceback.
    child.on('close', status => (status === 0 ? resolve(output.trim()) : reject(new Error(`docker failed: ${errors.trim().slice(-400)}`))));
    child.stdin.end(input);
  });
}
const gateway = async (...requests) => JSON.parse(await docker([...COMPOSE, 'api-gateway', 'python', '-c', REQUEST], JSON.stringify(requests)));

function ask(question, { hidden = false } = {}) {
  if (!process.stdin.isTTY) throw new Error('run this in a terminal; it has to ask for something');
  let muted = false;
  const output = new Writable({ write(chunk, _, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const input = readline.createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  return new Promise((resolve, reject) => {
    input.on('SIGINT', () => { input.close(); reject(new Error('stopped')); });
    input.question(question, text => { input.close(); if (hidden) process.stdout.write('\n'); resolve(text.trim()); });
    muted = hidden;
  });
}

let failures = 0;
function check(name, reply, status, reason) {
  const got = `${reply.status} ${reply.body?.error?.reason ?? ''}`.trim();
  const ok = reply.status === status && (!reason || reply.body?.error?.reason === reason);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}: ${got}${ok ? '' : `, expected ${status} ${reason ?? ''}`}`);
  return ok;
}

async function json(url, options = {}) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000), ...options });
  if (!response.ok) throw new Error(`${new URL(url).pathname} answered ${response.status}`);
  return response.json();
}

function settings() {
  const lines = fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/);
  const value = name => lines.find(l => l.startsWith(`${name}=`))?.slice(name.length + 1).trim();
  const [issuer, clientId] = [value('COGNITO_ISSUER'), value('COGNITO_WEB_CLIENT_ID')];
  if (!issuer || !clientId) throw new Error('.env needs COGNITO_ISSUER and COGNITO_WEB_CLIENT_ID; see docs/identity.md');
  return { issuer, clientId };
}

async function register(me) {
  console.log('\nRegistration. Only you see what you type; the invitation is not shown.');
  const body = {
    displayName: await ask('Display name: '), dateOfBirth: await ask('Date of birth (YYYY-MM-DD): '),
    organizationInvitationToken: await ask('Invitation token: ', { hidden: true }),
  };
  const post = (changes = {}) => ({ method: 'POST', path: '/v1/accounts', token: me.token, key: randomUUID(), body: { ...body, ...changes } });
  const [wrong, created, again, after] = await gateway(post({ organizationInvitationToken: secret() }), post(), post(), me);
  check('register with an unknown invitation', wrong, 404, 'INVITATION_INVALID');
  if (!check('register with the invitation', created, 201)) return undefined;
  check('register a second time', again, 409);
  check('GET /v1/me after registration', after, 200);
  return after;
}

async function main() {
  const options = new Set(process.argv.slice(2));
  const known = ['--register', '--grant-admin'];
  for (const option of options) if (!known.includes(option)) throw new Error(`unknown option ${option}; use ${known.join(' or ')}`);
  const { issuer, clientId } = settings();
  const provider = await json(`${issuer}/.well-known/openid-configuration`);
  const me = { method: 'GET', path: '/v1/me' };
  const [none, malformed] = await gateway(me, { ...me, token: 'malformed' });
  check('GET /v1/me without a token', none, 401, 'UNAUTHENTICATED');
  check('GET /v1/me with a malformed token', malformed, 401, 'UNAUTHENTICATED');

  const [state, nonce, verifier] = [secret(), secret(), secret()];
  const login = new URL(provider.authorization_endpoint);
  login.search = new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, scope: 'openid email phone', state, nonce,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const code = await waitForCode({ state, onReady: () => console.log(`\nOpen this link within ${SIGN_IN_MINUTES} minutes and sign in:\n\n${login}\n`) });
  const form = fields => ({ method: 'POST', body: new URLSearchParams({ client_id: clientId, ...fields }) });
  const tokens = await json(provider.token_endpoint, form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier }));
  try {
    const { keys } = await json(provider.jwks_uri);
    const claims = checkIdToken(tokens.id_token, { keys, issuer, clientId, nonce });
    const profile = await json(provider.userinfo_endpoint, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    if (profile.sub !== claims.sub) throw new Error('the ID token and UserInfo name different users');
    console.log(`PASS: Cognito sign-in with PKCE; ID token verified; email verified: ${profile.email_verified}`);

    me.token = tokens.access_token;
    const [wrongType, wrongSignature, genuine] = await gateway({ ...me, token: tokens.id_token }, { ...me, token: tamper(me.token) }, me);
    check('the ID token used as an access token', wrongType, 401, 'UNAUTHENTICATED');
    check('the access token with a changed signature', wrongSignature, 401, 'UNAUTHENTICATED');
    let account = genuine;
    if (genuine.status === 200) check('GET /v1/me with a genuine token (registered)', genuine, 200);
    else {
      check('GET /v1/me with a genuine token (not registered)', genuine, 403, 'ACCOUNT_NOT_REGISTERED');
      account = options.has('--register') ? await register(me) : undefined;
    }
    const found = account?.body.account;
    if (!found) return;
    console.log(`Account ${found.accountId}: ${found.status}, ${found.platformRole}, ${found.organizations.length} organization(s)`);
    if (!options.has('--grant-admin')) return;
    const admin = { ...me, path: '/v1/admin/accounts?pageSize=1' };
    if (found.platformRole !== 'PLATFORM_ROLE_ADMIN') {
      check('administration before the grant', (await gateway(admin))[0], 403);
      await docker([...COMPOSE, 'identity-svc', 'python', '-m', 'identity_svc.operator', 'grant-platform-admin', '--account', found.accountId]);
    }
    check('administration with the platform role', (await gateway(admin))[0], 200);
    const [first] = found.organizations;
    if (!first || first.role === 'ORGANIZATION_ROLE_ADMIN') return;
    // Also the first change that writes an audit event, so the event relay can be checked afterwards.
    if (!/^y(es)?$/i.test(await ask('\nMake this account an administrator of its organization too? [y/N] '))) return;
    const [appointed] = await gateway({
      method: 'PUT', path: `/v1/organizations/${first.organizationId}/members/${found.accountId}`, token: me.token,
      key: randomUUID(), body: { role: 'ORGANIZATION_ROLE_ADMIN', reason: 'First administrator of the organization' },
    });
    check('appoint the organization administrator', appointed, 200);
  } finally {
    // The test needs no lasting sign-in.
    if (tokens.refresh_token) {
      await fetch(provider.revocation_endpoint, { ...form({ token: tokens.refresh_token }), signal: AbortSignal.timeout(10_000) })
        .catch(() => console.log('The refresh token could not be revoked; it expires by itself.'));
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try { await main(); } catch (error) { console.error(`FAIL: ${error.message}`); failures += 1; }
  process.exit(failures ? 1 : 0);
}
