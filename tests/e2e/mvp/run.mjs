#!/usr/bin/env node
// CU-047: the MVP journey through the real web app, gateway, Identity, Group, PostgreSQL and RabbitMQ.
// Only Cognito is a stand-in, and in one check Notification.
//
// Uses its own Compose project with its own volumes, all removed at the end. The development project is untouched.
// Usage: node tests/e2e/mvp/run.mjs [--no-build] [--screenshots <folder>]
// Needs: Docker, `npm ci` in apps/web, `npx playwright install chromium`, and the local secrets and certificates.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..');
const { chromium, expect: baseExpect } = createRequire(path.join(root, 'apps/web/package.json'))('@playwright/test');
const HOST = 'https://cognito-idp.test-1.amazonaws.com', ISSUER = `${HOST}/e2e_pool`, CLIENT = 'e2ewebclient';
const APP = 'http://localhost:3210', CONTROL = 'http://127.0.0.1:8090';
const shots = process.argv.includes('--screenshots') ? path.resolve(process.argv[process.argv.indexOf('--screenshots') + 1]) : undefined;
const project = `circleup-e2e-${randomBytes(3).toString('hex')}`;
const certs = fs.mkdtempSync(path.join(os.tmpdir(), 'circleup-e2e-')); // short: Docker Desktop cannot mount files at very long paths
const user = process.getuid ? [process.getuid(), process.getgid()] : [10001, 10001];
const slashes = p => p.replaceAll('\\', '/');
const clean = { ...process.env, E2E_CERTS: slashes(certs), E2E_DIR: slashes(here), E2E_ROOT: slashes(root),
  CIRCLEUP_SERVICE_UID: String(user[0]), CIRCLEUP_SERVICE_GID: String(user[1]),
  COGNITO_ISSUER: ISSUER, COGNITO_WEB_CLIENT_ID: CLIENT, COGNITO_MOBILE_CLIENT_ID: '' };
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml'), '-f', path.join(here, 'compose.yaml')];
const expect = baseExpect.configure({ timeout: 20_000 });
const run = (command, args, allowFailure = false) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { cwd: root, env: clean }); let out = '', err = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; }); child.on('error', reject);
  child.on('close', code => (code === 0 || allowFailure ? resolve(out.trim()) : reject(new Error(`${command} ${args.join(' ').slice(-200)}\n${err}${out}`))));
});
const docker = (...args) => run('docker', [...compose, ...args]);
const operator = (...args) => docker('exec', '-T', 'identity-svc', 'python', '-m', 'identity_svc.operator', ...args);
async function control(route, input) {
  const response = await fetch(CONTROL + route, { method: 'POST', body: JSON.stringify(input) });
  const { result, error } = await response.json();
  if (error) throw new Error(`gateway call failed: ${error}`);
  return result;
}
const token = (name, claims, options) => control('/token', { name, claims, options });
async function call(method, route, bearer, body) {
  const headers = { ...(bearer && { authorization: `Bearer ${bearer}` }), ...(body && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'idempotency-key': randomUUID() }) };
  const { status, content } = await control('/call', { method, route, headers, body });
  return { status, reason: content?.error?.reason ?? '', content };
}
let passed = 0, failed = 0, browser;
const started = Date.now();
async function check(name, work, needed = false) {
  try { await work(); passed += 1; console.log(`PASS: ${name}`); }
  catch (error) { failed += 1; console.log(`FAIL: ${name}\n${String(error.message).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 1500)}`); if (needed) throw error; }
}
async function person() {
  const context = await browser.newContext({ baseURL: APP, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.on('requestfailed', r => { const why = r.failure()?.errorText; if (why !== 'net::ERR_ABORTED') console.log(`  browser: ${new Date().toISOString()} ${r.method()} ${r.url().split(/[?#]/)[0]} ${why}`); });
  return page;
}
const shot = (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
async function login(page, name) {
  await page.getByLabel('Username').fill(name);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
async function register(page, name, display, invitation, born = '1990-02-28') {
  await page.goto(`/onboarding#${invitation}`);
  if (name === 'ann') await shot(page, '1-sign-in');
  await page.getByRole('link', { name: 'Sign in to continue' }).click();
  await login(page, name);
  await page.getByLabel('Display name').fill(display);
  await page.getByLabel('Date of birth').fill(born);
  if (name === 'ann') await shot(page, '2-activate');
  await page.getByRole('button', { name: 'Activate my account' }).click();
}
try {
  if (!process.argv.includes('--no-build')) await docker('build', '-q', 'identity-svc', 'group-svc', 'api-gateway', 'web-e2e');
  const made = JSON.parse(await run('docker', ['run', '--rm', '--network', 'none', '--mount', `type=bind,source=${path.join(here, 'make_certs.py')},target=/make_certs.py,readonly`,
    '--entrypoint', 'python', 'circleup-e2e/identity-svc:test', '-B', '/make_certs.py']));
  made['bundle.crt'] = made['ca.crt'] + fs.readFileSync(path.join(root, 'infra/compose/secrets/pki/runtime/ca.crt'), 'utf8');
  for (const [name, content] of Object.entries(made)) fs.writeFileSync(path.join(certs, name), content);
  fs.chmodSync(certs, 0o755);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  await docker('up', '-d', '--wait', '--wait-timeout', '120', 'postgres', 'rabbitmq');
  await run('node', ['scripts/infra/provision-databases.mjs', '--project', project]);
  await run('node', ['scripts/infra/provision-broker.mjs', '--project', project]);
  await docker('--profile', 'migrate', 'up', '--no-build', '--exit-code-from', 'identity-svc-migrate', 'identity-svc-migrate');
  await docker('--profile', 'migrate', 'up', '--no-build', '--exit-code-from', 'group-svc-migrate', 'group-svc-migrate');
  await docker('--profile', 'services', 'up', '-d', '--no-build', '--wait', '--wait-timeout', '120', 'identity-svc', 'group-svc', 'api-gateway', 'web-e2e');
  const bound = (await docker('ps', '--format', '{{.Name}} {{.Ports}}')).split('\n').filter(l => /->/.test(l)).join('; ');
  assert.ok(!/0\.0\.0\.0:|\[::\]:/.test(bound) && !/api-gateway.*->/.test(bound), bound);
  for (let i = 0; ; i += 1) { if (await fetch(APP).then(r => r.ok, () => false)) break; assert.ok(i < 60, 'the Web app did not start'); await new Promise(r => { setTimeout(r, 500); }); }
  browser = await chromium.launch({ args: ['--host-resolver-rules=MAP cognito-idp.test-1.amazonaws.com:443 127.0.0.1:4443'] });
  console.log(`stack ready after ${((Date.now() - started) / 1000).toFixed(0)} s; published: ${bound}`);

  const organization = (await operator('create-organization', '--name', 'Pilot', '--region', 'IN')).match(/organization (\S+)/)[1];
  const invite = async name => (await operator('invite', '--organization', organization, '--email', `${name}@example.com`)).match(/token (\S+)/)[1];
  const ann = await person(), ben = await person(), cat = await person(), kim = await person();
  let groupId, link;

  await check('the gateway refuses missing, foreign, expired and wrongly signed tokens, and accepts a valid one', async () => {
    const now = Math.floor(Date.now() / 1000);
    const cases = { none: undefined, garbage: 'x.y.z', 'other client': await token('zoe', { client_id: 'other' }), 'ID token': await token('zoe', { token_use: 'id' }),
      expired: await token('zoe', { iat: now - 7200, exp: now - 3600 }), 'other issuer': await token('zoe', { iss: `${HOST}/other_pool` }), 'wrong key': await token('zoe', {}, { wrongKey: true }) };
    for (const [name, value] of Object.entries(cases)) assert.equal((await call('GET', '/v1/me', value)).status, 401, name);
    // A caller cannot name its own user: internal headers are ignored.
    const forged = await control('/call', { method: 'GET', route: '/v1/me', headers: { 'circleup-principal': 'x.y.z', 'circleup-account-id': randomUUID() } });
    assert.equal(forged.status, 401, 'forged internal headers');
    const known = await call('GET', '/v1/me', await token('zoe'));
    assert.deepEqual([known.status, known.reason], [403, 'ACCOUNT_NOT_REGISTERED']);
  });
  await check('an invited person signs in, registers and sees the verified address', async () => {
    await register(ann, 'ann', 'Ann', await invite('ann'));
    await expect(ann.getByRole('heading', { name: 'Welcome, Ann' })).toBeVisible();
    await ann.goto('/profile');
    await expect(ann.getByText('ann@example.com')).toBeVisible();
    await expect(ann.getByText('Verified', { exact: true })).toBeVisible();
    await expect(ann.getByText('Pilot')).toBeVisible();
    await shot(ann, '3-profile');
  }, true);
  await check('someone under 18 is refused', async () => {
    await register(kim, 'kim', 'Kim', await invite('kim'), `${new Date().getUTCFullYear() - 15}-01-01`);
    await expect(kim.getByText('You do not meet the age requirement.')).toBeVisible();
    await shot(kim, '4-too-young');
  });
  await check('the age limit is exact: 18 today may register, 18 tomorrow may not', async () => {
    const on = days => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear() - 18, d.getUTCMonth(), d.getUTCDate() + days)).toISOString().slice(0, 10); };
    const apply = async (name, dateOfBirth) => call('POST', '/v1/accounts', await token(name), { displayName: name, dateOfBirth, organizationInvitationToken: await invite(name) });
    const young = await apply('almost', on(1)), adult = await apply('just', on(0));
    assert.deepEqual([young.reason, adult.status], ['AGE_NOT_ELIGIBLE', 201], JSON.stringify([young, adult]));
  });
  await check('an organization invitation does not work for another address', async () => {
    const page = await person();
    await register(page, 'eve', 'Eve', await invite('someone-else'));
    await expect(page.getByLabel('Invitation code')).toHaveAccessibleDescription(/sent to a different email address/);
  });
  await check('the owner creates a group and an invitation link', async () => {
    await ann.goto('/groups');
    await expect(ann.getByText('You are not in a group yet')).toBeVisible();
    await ann.getByRole('link', { name: 'Create a group' }).click();
    await ann.getByLabel('Name').fill('Weekend hikers');
    await ann.getByLabel('Organization').selectOption('Pilot');
    await ann.getByRole('button', { name: 'Create group' }).click();
    await expect(ann.getByRole('heading', { name: 'Invite people to Weekend hikers' })).toBeVisible();
    groupId = new URL(ann.url()).pathname.split('/')[2];
    await expect(ann.getByText('Open invitations cannot be shown or withdrawn yet.')).toBeVisible();
    await ann.getByRole('button', { name: 'Create invitation link' }).click();
    await expect(ann.getByLabel('Send this link')).toHaveValue(/\/invite#/);
    await shot(ann, '5-invitation-link');
    link = new URL(await ann.getByLabel('Send this link').inputValue());
  }, true);
  await check('someone new opens the link, registers and joins', async () => {
    await ben.goto(link.pathname + link.hash);
    await ben.getByRole('link', { name: 'Sign in to continue' }).click();
    await login(ben, 'ben');
    await ben.getByRole('link', { name: 'Set up my account' }).click();
    await ben.getByLabel('Display name').fill('Ben');
    await ben.getByLabel('Date of birth').fill('1985-06-01');
    await ben.getByLabel('Invitation code').fill(await invite('ben'));
    await ben.getByRole('button', { name: 'Activate my account' }).click();
    await ben.getByRole('link', { name: 'Continue to your group invitation' }).click();
    await expect(ben.getByText('Ann invited you. The group has 1 member.')).toBeVisible();
    await shot(ben, '6-invitation');
    await ben.getByRole('button', { name: 'Join Weekend hikers' }).click();
    await expect(ben).toHaveURL(`/groups/${groupId}`);
    const members = ben.getByRole('main').getByRole('listitem');
    await expect(members).toHaveCount(2);
    await expect(members.filter({ hasText: 'Ann' })).toContainText('Owner');
    await expect(members.filter({ hasText: 'Ben (you)' })).toBeVisible();
    await expect(ben.getByText('Active', { exact: true })).toBeVisible();
    await shot(ben, '7-group');
  }, true);
  await check('a member who is not the owner cannot invite', async () => {
    await ben.goto(`/groups/${groupId}/invitations`);
    await expect(ben.getByText('Only the owner of the group can invite people.')).toBeVisible();
    assert.equal((await call('POST', `/v1/groups/${groupId}/invitations`, await token('ben'), { channel: 'INVITATION_CHANNEL_LINK' })).status, 403);
  });
  await check('a used link admits nobody else, and a stranger cannot see the group', async () => {
    await register(cat, 'cat', 'Cat', await invite('cat'));
    await expect(cat.getByRole('heading', { name: 'Welcome, Cat' })).toBeVisible();
    await cat.goto(link.pathname + link.hash);
    await expect(cat.getByRole('alert').filter({ hasText: 'not valid' })).toBeVisible();
    for (const id of [groupId, randomUUID(), 'does-not-exist']) {
      await cat.goto(`/groups/${id}`);
      await expect(cat.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    }
  });
  await check('adding an address fails clearly while Notification is not built', async () => {
    await cat.goto('/profile');
    await cat.getByLabel('Add an email address or phone number').fill('cat2@example.com');
    const answer = cat.waitForResponse(r => r.url().endsWith('/v1/me/contacts'));
    await cat.getByRole('button', { name: 'Send code' }).click();
    const refused = await answer;
    console.log(`  adding an address: ${refused.status()} ${await refused.text()}`);
    assert.ok([503, 504].includes(refused.status()), String(refused.status()));
    await expect(cat.getByRole('alert').filter({ hasText: refused.status() === 503 ? /temporarily unavailable/ : /took too long/ })).toBeVisible();
    await cat.reload();
    await expect(cat.getByText('cat@example.com')).toBeVisible();
    await expect(cat.getByText('cat2@example.com')).toHaveCount(0);
  });
  await check('adding an address also fails clearly when Notification takes the call and hangs', async () => {
    await docker('--profile', 'services', 'up', '-d', '--no-build', '--no-deps', 'notification-svc');
    const logs = () => docker('logs', '--no-color', 'notification-svc');
    for (let i = 0; !(await logs()).includes('ready'); i += 1) { assert.ok(i < 30, await logs()); await new Promise(r => { setTimeout(r, 500); }); }
    const bearer = await token('cat');
    // Identity may still be waiting to reconnect after the earlier refusal, so repeat until the stand-in has the call.
    for (let i = 0; !(await logs()).includes('call taken'); i += 1) {
      assert.ok(i < 10, 'the stand-in never got a call');
      const begun = Date.now(), r = await call('POST', '/v1/me/contacts', bearer, { kind: 'CONTACT_KIND_EMAIL', address: 'cat3@example.com' });
      console.log(`  API: ${r.status} ${r.reason} after ${Date.now() - begun} ms`);
      assert.equal(r.status, 503);
    }
    await cat.goto('/profile');
    await cat.getByLabel('Add an email address or phone number').fill('cat3@example.com');
    const answer = cat.waitForResponse(r => r.url().endsWith('/v1/me/contacts')), begun = Date.now();
    await cat.getByRole('button', { name: 'Send code' }).click();
    const refused = await answer;
    console.log(`  Web: ${refused.status()} after ${Date.now() - begun} ms`);
    assert.equal(refused.status(), 503);
    await expect(cat.getByRole('alert').filter({ hasText: /temporarily unavailable/ })).toBeVisible();
    await cat.reload();
    await expect(cat.getByText('cat@example.com')).toBeVisible();
    await expect(cat.getByText('cat3@example.com')).toHaveCount(0);
  });
  await check('two people with one link: one joins. One person with five links, 10 times: joins once', async () => {
    const [a, b, c] = await Promise.all(['ann', 'ben', 'cat'].map(n => token(n)));
    const make = async name => { const r = await call('POST', '/v1/groups', a, { name }); assert.equal(r.status, 201, JSON.stringify(r)); return r.content.group.groupId; };
    const newLink = async id => { const r = await call('POST', `/v1/groups/${id}/invitations`, a, { channel: 'INVITATION_CHANNEL_LINK' }); assert.equal(r.status, 201, JSON.stringify(r)); return r.content.token; };
    const accept = (bearer, value) => call('POST', '/v1/invitations/accept', bearer, { token: value });
    const race = await make('Race'), one = await newLink(race);
    const both = await Promise.all([accept(b, one), accept(c, one)]);
    assert.deepEqual(both.map(r => r.reason).sort(), ['', 'INVITATION_INVALID'], JSON.stringify(both));
    for (let round = 1; round <= 10; round += 1) {
      const id = await make(`Round ${round}`), links = await Promise.all(Array.from({ length: 5 }, () => newLink(id)));
      const results = await Promise.all(links.map(l => accept(b, l)));
      assert.deepEqual(results.map(r => `${r.status} ${r.reason}`).sort(), ['200 ', ...Array(4).fill('409 ALREADY_EXISTS')], `round ${round}: ${JSON.stringify(results)}`);
      assert.equal((await call('GET', `/v1/groups/${id}`, a)).content.group.memberCount, 2, `round ${round}`);
    }
  });
  await check('the web app refuses forged writes and does not forward administration', async () => {
    const write = (route, headers) => cat.request.post(`${APP}/api/v1${route}`, { headers, data: { name: 'Forged' } });
    const reason = async response => `${response.status()} ${(await response.json()).error.reason}`;
    assert.equal(await reason(await write('/groups', { origin: 'https://evil.example' })), '403 CSRF_REJECTED', 'other origin');
    assert.equal(await reason(await write('/groups', { origin: APP })), '403 CSRF_REJECTED', 'no token');
    assert.equal((await write(`/admin/accounts/${randomUUID()}/suspend`, { origin: APP })).status(), 404, 'administration');
    assert.equal(((await call('GET', '/v1/groups', await token('cat'))).content.groups ?? []).filter(g => g.name === 'Forged').length, 0);
  });
  await check('CU-048: strangers, members and unregistered people are refused what is not theirs', async () => {
    const [a, b, c, z] = await Promise.all(['ann', 'ben', 'cat', 'zoe'].map(n => token(n)));
    const id = async bearer => (await call('GET', '/v1/me', bearer)).content.account.accountId;
    const [annId, benId] = await Promise.all([a, b].map(id));
    const other = (await operator('create-organization', '--name', 'Elsewhere', '--region', 'IN')).match(/organization (\S+)/)[1];
    const group = `/v1/groups/${groupId}`, link = { channel: 'INVITATION_CHANNEL_LINK' }, admin = { role: 'ORGANIZATION_ROLE_ADMIN', reason: 'test' };
    const contact = { kind: 'CONTACT_KIND_EMAIL', address: 'x@example.com' };
    const attempts = [
      ['stranger reads the group', c, 'GET', group], ['stranger lists members', c, 'GET', `${group}/members`], ['stranger invites', c, 'POST', `${group}/invitations`, link],
      ['stranger removes a member', c, 'DELETE', `${group}/members/${benId}`], ['member invites', b, 'POST', `${group}/invitations`, link],
      ['member removes the owner', b, 'DELETE', `${group}/members/${annId}`],
      ['member lists the organization', b, 'GET', `/v1/organizations/${organization}/members`], ['member makes themselves administrator', b, 'PUT', `/v1/organizations/${organization}/members/${benId}`, admin],
      ['member invites to the organization', b, 'POST', `/v1/organizations/${organization}/invitations`, contact], ['member creates an organization', b, 'POST', '/v1/organizations', { name: 'Mine', region: 'IN' }],
      ['outsider reads another organization', b, 'GET', `/v1/organizations/${other}`], ['outsider creates a group for it', b, 'POST', '/v1/groups', { name: 'Taken', organizationId: other }],
      ['member lists all accounts', b, 'GET', '/v1/admin/accounts'], ['member reads an account', b, 'GET', `/v1/admin/accounts/${annId}`], ['member suspends an account', b, 'POST', `/v1/admin/accounts/${annId}/suspend`, { reason: 'test' }],
      ['unregistered person creates a group', z, 'POST', '/v1/groups', { name: 'Ghosts' }], ['unregistered person reads the group', z, 'GET', group],
    ];
    const wrong = [];
    for (const [name, bearer, method, route, body] of attempts) {
      const { status, reason } = await call(method, route, bearer, body);
      console.log(`  ${name}: ${status} ${reason}`);
      if (![403, 404].includes(status)) wrong.push(`${name}: ${status} ${reason}`);
    }
    assert.deepEqual(wrong, []);
    const own = (await call('GET', group, a)).content.group;
    assert.deepEqual([own.memberCount, own.ownerAccountId], [2, annId], 'nothing changed');
    // Somebody who is removed loses access with their next request.
    const made = (await call('POST', '/v1/groups', a, { name: 'Short stay' })).content.group.groupId;
    const invited = (await call('POST', `/v1/groups/${made}/invitations`, a, link)).content.token;
    assert.equal((await call('POST', '/v1/invitations/accept', b, { token: invited })).status, 200);
    assert.equal((await call('GET', `/v1/groups/${made}`, b)).status, 200);
    const removed = await call('DELETE', `/v1/groups/${made}/members/${benId}`, a);
    assert.equal(removed.status, 200, JSON.stringify(removed));
    assert.equal((await call('GET', `/v1/groups/${made}`, b)).status, 403, 'after the removal');
  });
  await check('a group admits at most 20 people, also when two want the last seat', async () => {
    const [a, b, c] = await Promise.all(['ann', 'ben', 'cat'].map(n => token(n)));
    const made = await call('POST', '/v1/groups', a, { name: 'Full house' }); assert.equal(made.status, 201, JSON.stringify(made));
    const id = made.content.group.groupId, size = async () => (await call('GET', `/v1/groups/${id}`, a)).content.group.memberCount;
    const newLink = async () => { const r = await call('POST', `/v1/groups/${id}/invitations`, a, { channel: 'INVITATION_CHANNEL_LINK' }); assert.equal(r.status, 201, JSON.stringify(r)); return r.content.token; };
    const last = [await newLink(), await newLink(), await newLink()];
    const join = async name => {
      const bearer = await token(name);
      const account = await call('POST', '/v1/accounts', bearer, { displayName: name, dateOfBirth: '1990-01-01', organizationInvitationToken: await invite(name) }); assert.equal(account.status, 201, JSON.stringify(account));
      const joined = await call('POST', '/v1/invitations/accept', bearer, { token: await newLink() }); assert.equal(joined.status, 200, JSON.stringify(joined));
    };
    const names = Array.from({ length: 18 }, (_, i) => `guest${i + 1}`);
    while (names.length) await Promise.all(names.splice(0, 3).map(join));
    assert.equal(await size(), 19);
    const race = await Promise.all([b, c].map((bearer, i) => call('POST', '/v1/invitations/accept', bearer, { token: last[i] })));
    assert.deepEqual(race.map(r => r.reason).sort(), ['', 'GROUP_FULL'], JSON.stringify(race));
    assert.equal(await size(), 20);
    const late = race[0].reason ? ben : cat;
    await late.goto(`/invite#${last[2]}`);
    await late.getByRole('button', { name: 'Join Full house' }).click();
    await expect(late.getByText('This group is full.')).toBeVisible();
    await shot(late, '8-group-full');
    assert.equal(await size(), 20);
  });
  await check('signing out ends the session, and the old cookie is worthless', async () => {
    const cookies = await cat.context().cookies(APP);
    await cat.getByRole('button', { name: 'Sign out' }).click();
    await expect(cat).toHaveURL('/');
    await cat.context().addCookies(cookies);
    await cat.goto('/groups');
    await expect(cat).toHaveURL(/\/signin/);
  });
  await check('a suspended person is locked out at once', async () => {
    const id = async name => (await call('GET', '/v1/me', await token(name))).content.account.accountId;
    const benId = await id('ben');
    assert.equal((await call('POST', `/v1/admin/accounts/${benId}/suspend`, await token('ann'), { reason: 'test' })).status, 403, 'not an administrator yet');
    await operator('grant-platform-admin', '--account', await id('ann'));
    const done = await call('POST', `/v1/admin/accounts/${benId}/suspend`, await token('ann'), { reason: 'test' });
    assert.equal(done.status, 200, JSON.stringify(done));
    await ben.goto('/groups');
    await expect(ben.getByRole('heading', { name: 'This account is not active' })).toBeVisible();
  });
  if (failed) throw new Error('some checks failed');
} catch (error) {
  if (!failed) { failed = 1; console.log(`FAIL: setup\n${String(error.stack).slice(0, 3000)}`); }
  if (browser) for (const [i, context] of browser.contexts().entries()) for (const page of context.pages()) console.log(`page ${i} ${page.url()}\n${(await page.getByRole('main').innerText().catch(() => '')).slice(0, 500)}`);
  console.log((await run('docker', [...compose, 'logs', '--no-color', '--tail', '200', 'identity-svc', 'group-svc', 'api-gateway', 'web-e2e'], true)).split('\n').filter(l => !l.includes('health.v1')).join('\n').slice(-7000));
} finally {
  await browser?.close().catch(() => undefined);
  fs.rmSync(certs, { recursive: true, force: true });
  await run('docker', [...compose, '--profile', '*', 'down', '-v', '--timeout', '15'], true);
  console.log(`${passed} passed, ${failed} failed, ${((Date.now() - started) / 1000).toFixed(0)} s; ${project} removed`);
}
process.exit(failed ? 1 : 0);
