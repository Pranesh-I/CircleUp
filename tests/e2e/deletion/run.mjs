#!/usr/bin/env node
// Deleting an account with all eight real services, the gateway, PostgreSQL, RabbitMQ, Redis and object storage (OPEN-09, OPEN-18).
// Only Cognito is a stand-in. Its own Compose project with its own volumes, all removed at the end; the development project is untouched.
//
// Usage: node tests/e2e/deletion/run.mjs [--no-build]
// Needs: Docker, the local secrets and certificates, the images circleup/*:dev as a base, and circleup-e2e/web:test from tests/e2e/mvp.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..');
const ISSUER = 'https://cognito-idp.test-1.amazonaws.com/e2e_pool', CONTROL = 'http://127.0.0.1:8091';
const NAMES = ['identity', 'group', 'expense', 'location', 'media', 'call', 'event', 'notification'];
const project = `circleup-deletion-${randomBytes(3).toString('hex')}`;
const certs = fs.mkdtempSync(path.join(os.tmpdir(), 'circleup-e2e-'));
const user = process.getuid ? [process.getuid(), process.getgid()] : [10001, 10001];
const env = { ...process.env, E2E_CERTS: certs.replaceAll('\\', '/'), CIRCLEUP_SERVICE_UID: String(user[0]), CIRCLEUP_SERVICE_GID: String(user[1]),
  COGNITO_ISSUER: ISSUER, COGNITO_WEB_CLIENT_ID: 'e2ewebclient', COGNITO_MOBILE_CLIENT_ID: '' };
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'), '-f', path.join(here, 'compose.yaml')];
const run = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { cwd: root, env }); let out = '', err = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; }); child.on('error', reject);
  child.on('close', code => (code === 0 ? resolve(out.trim()) : reject(new Error(`${command} ${args.join(' ').slice(-200)}\n${err.slice(-3000)}${out.slice(-1500)}`))));
});
const docker = (...args) => run('docker', [...compose, ...args]);
const operator = (...args) => docker('exec', '-T', 'identity-svc', 'python', '-m', 'identity_svc.operator', ...args);
async function control(route, input) {
  const { result, error } = await (await fetch(CONTROL + route, { method: 'POST', body: JSON.stringify(input) })).json();
  if (error) throw new Error(error);
  return result;
}
const tokens = {};
async function ask(name, method, route, body) {
  tokens[name] ??= await control('/token', { name });
  const headers = { authorization: `Bearer ${tokens[name]}`, ...(body && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'idempotency-key': randomUUID() }) };
  return control('/call', { method, route, headers, body });
}
async function call(...args) {
  const { status, content } = await ask(...args);
  assert.ok(status < 300, `${args.slice(0, 3).join(' ')}: ${status} ${JSON.stringify(content)}`);
  return content;
}
async function until(what, look, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; ;) {
    const last = await look();
    if (last === true) return;
    assert.ok(Date.now() < end, `${what}, not after ${seconds} s: ${last}`);
    await new Promise(r => { setTimeout(r, 500); });
  }
}
/** Every row of every database that contains one of these texts, as "database.table". */
async function traces(...texts) {
  const found = new Set();
  await Promise.all(NAMES.map(async name => {
    const dump = await docker('exec', '-T', 'postgres', 'sh', '-c', `PGPASSWORD="$(cat /run/secrets/postgres_password)" pg_dump -h 127.0.0.1 -U "$POSTGRES_USER" --data-only ${name}_db`);
    let table = '';
    for (const line of dump.split('\n')) {
      if (line.startsWith('COPY ')) table = line.split(' ')[1].split('.')[1];
      else if (texts.some(text => line.includes(text))) found.add(`${name}.${table}`);
    }
  }));
  return [...found].sort();
}
/** Name, words, address and phone of the person who leaves. */
const PERSONAL = ['Dana Leaving', 'Danas words', 'Danas dinner', 'dana@example.com', 'danas-phone-token'];
let failed = 0;
async function check(name, work, needed = false) {
  try { const extra = await work(); console.log(`PASS: ${name}${extra ? `: ${extra}` : ''}`); }
  catch (error) { failed += 1; console.log(`FAIL: ${name}\n${String(error.message).slice(0, 1500)}`); if (needed) throw error; }
}
const started = Date.now(), seconds = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
try {
  if (!process.argv.includes('--no-build')) {
    await Promise.all([...NAMES.map(n => [`${n}-svc`, `services/${n}-svc`, `${n}_svc`]), ['api-gateway', 'gateway', 'circleup_gateway']].map(([image, source, pack]) => run('docker', [
      'build', '-q', '--network', 'none', '-f', 'tests/e2e/deletion/service.Dockerfile', '--build-arg', `BASE=circleup/${image}:dev`, '--build-arg', `SOURCE=${source}`,
      '--build-arg', `PACKAGE=${pack}`, '-t', `circleup-deletion/${image}:test`, '.'])));
    console.log(`images built after ${seconds()}`);
  }
  const made = JSON.parse(await run('docker', ['run', '--rm', '--network', 'none', '--mount', `type=bind,source=${path.join(root, 'tests/e2e/mvp/make_certs.py')},target=/make_certs.py,readonly`,
    '--entrypoint', 'python', 'circleup-deletion/identity-svc:test', '-B', '/make_certs.py']));
  made['bundle.crt'] = made['ca.crt'] + fs.readFileSync(path.join(root, 'infra/compose/secrets/pki/runtime/ca.crt'), 'utf8');
  for (const [name, content] of Object.entries(made)) fs.writeFileSync(path.join(certs, name), content);
  fs.chmodSync(certs, 0o755);
  await docker('--profile', 'storage', 'up', '-d', '--wait', '--wait-timeout', '120', 'postgres', 'redis', 'rabbitmq', 'object-storage');
  for (const part of ['databases', 'broker', 'object-storage']) await run('node', [`scripts/infra/provision-${part}.mjs`, '--project', project]);
  await Promise.all(NAMES.map(n => docker('--profile', 'migrate', 'run', '--rm', '-T', '--no-deps', `${n}-svc-migrate`)));
  await docker('--profile', 'services', 'up', '-d', '--no-build', '--wait', '--wait-timeout', '180', ...NAMES.map(n => `${n}-svc`), 'location-worker', 'api-gateway', 'control');
  await until('the control port', () => fetch(CONTROL, { method: 'POST' }).then(() => true, () => 'closed'));
  console.log(`stack ready after ${seconds()}`);

  const organization = (await operator('create-organization', '--name', 'Pilot', '--region', 'IN')).match(/organization (\S+)/)[1];
  const id = {};
  for (const [name, display] of [['dana', 'Dana Leaving'], ['ben', 'Ben'], ['cat', 'Cat']]) {
    const invitation = (await operator('invite', '--organization', organization, '--email', `${name}@example.com`)).match(/token (\S+)/)[1];
    id[name] = (await call(name, 'POST', '/v1/accounts', { displayName: display, dateOfBirth: '1990-02-28', organizationInvitationToken: invitation })).account.accountId;
  }
  async function group(owner, ...others) {
    const { group: made } = await call(owner, 'POST', '/v1/groups', { name: `Group of ${owner}`, organizationId: organization });
    for (const other of others) {
      const { token } = await call(owner, 'POST', `/v1/groups/${made.groupId}/invitations`, { channel: 'INVITATION_CHANNEL_LINK' });
      await call(other, 'POST', '/v1/invitations/accept', { token });
    }
    return made.groupId;
  }
  const own = await group('dana', 'ben', 'cat'), guest = await group('ben', 'cat', 'dana');
  const soon = h => new Date(Date.now() + h * 3600e3).toISOString();
  let expense;
  await check('somebody with data in every part of the app', async () => {
    for (const g of [own, guest]) await call('dana', 'POST', `/v1/groups/${g}/messages`, { text: 'Danas words' });
    ({ expense } = await call('dana', 'POST', `/v1/groups/${own}/expenses`, { description: 'Danas dinner', payerAccountId: id.dana, currencyCode: 'INR', amountMinor: '100001',
      splitMethod: 'SPLIT_METHOD_EQUAL', shares: Object.values(id).map(accountId => ({ accountId })), expenseTime: soon(-1) }));
    await call('dana', 'POST', `/v1/groups/${guest}/events`, { title: 'Hike', startTime: soon(48), endTime: soon(50), timeZone: 'Asia/Kolkata', startAction: 'START_ACTION_NOTIFY', reminderMinutesBefore: [60] });
    const { session } = await call('dana', 'POST', `/v1/groups/${own}/location/sessions`, { duration: 'SHARING_DURATION_FIFTEEN_MINUTES', consent: true });
    await call('dana', 'POST', `/v1/groups/${own}/location/sessions/${session.sessionId}/positions`, { sequence: '1', position: { latitude: 15.5, longitude: 73.8, accuracyMeters: 5, captureTime: soon(0) } });
    await call('dana', 'POST', '/v1/me/devices', { platform: 'DEVICE_PLATFORM_ANDROID', pushToken: 'danas-phone-token' });
    await until('the stored traces', async () => { const f = await traces(id.dana); return ['identity', 'group', 'expense', 'location', 'event', 'notification'].every(n => f.some(t => t.startsWith(`${n}.`))) || f.join(' '); });
  }, true);
  await check('the search below finds the person while the account exists', async () => {
    for (const text of PERSONAL) assert.notDeepEqual(await traces(text), [], text);
  }, true);
  const amounts = async () => { const { debts } = await call('ben', 'GET', `/v1/groups/${own}/debts`); return debts.map(d => d.amountMinor).sort(); };
  const before = await amounts();
  let moment;
  await check('access ends at once', async () => {
    await call('dana', 'DELETE', '/v1/me');
    moment = Date.now();
    for (const route of ['/v1/me', '/v1/groups', `/v1/groups/${guest}/messages`]) { const { status } = await ask('dana', 'GET', route); assert.ok([401, 403].includes(status), `${route}: ${status}`); }
  }, true);
  await check('all seven services report', async () => {
    await until('the reports', async () => { const text = await operator('deletions'); return /waits for no service/.test(text) || text; }, 120);
    return `${((Date.now() - moment) / 1000).toFixed(1)} s after the deletion`;
  });
  await check('the owned group belongs to the longest-standing member, and both groups go on', async () => {
    const { group: mine } = await call('ben', 'GET', `/v1/groups/${own}`), { group: other } = await call('ben', 'GET', `/v1/groups/${guest}`);
    assert.deepEqual([mine.ownerAccountId, mine.memberCount, other.memberCount], [id.ben, 2, 2]);
  });
  await check('debts stay exact', async () => { const after = await amounts(); assert.deepEqual(after, before); return after.join(', '); });
  await check('messages have no text any more, and the expense does not name the person', async () => {
    for (const g of [own, guest]) assert.deepEqual((await call('ben', 'GET', `/v1/groups/${g}/messages`)).messages.map(m => [m.deleted, m.text]), [[true, '']]);
    const { expense: now } = await call('ben', 'GET', `/v1/groups/${own}/expenses/${expense.expenseId}`);
    assert.ok(!JSON.stringify(now).includes(id.dana) && !JSON.stringify(now).includes('Dana'), JSON.stringify(now));
  });
  await check('nothing in any database says who the person was', async () => { assert.deepEqual(await traces(...PERSONAL), []); });
  await check('where the account ID still stands', async () => (await traces(id.dana)).join(', ') || 'nowhere');
  await check('an operator confirms that the sign-in is gone, and the deletion is complete', async () => {
    assert.match(await operator('confirm-sign-in-deleted', '--account', id.dana), /is complete/);
    assert.match(await operator('deletions'), /no unfinished deletions/);
  });
  await check('the others can still use everything', async () => {
    await call('ben', 'POST', `/v1/groups/${own}/messages`, { text: 'Still here' });
    assert.equal((await call('cat', 'GET', `/v1/groups/${own}/members`)).members.length, 2);
  });
} catch (error) {
  failed += 1;
  console.log(String(error.stack).slice(0, 3000));
  console.log((await docker('--profile', '*', 'logs', '--no-color', '--tail', '15').catch(e => e.message)).slice(-6000));
} finally {
  await docker('--profile', '*', 'down', '-v', '--timeout', '10').catch(e => console.log(e.message));
  fs.rmSync(certs, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED after ${seconds()}` : `all passed after ${seconds()}`);
process.exitCode = failed ? 1 : 0;
