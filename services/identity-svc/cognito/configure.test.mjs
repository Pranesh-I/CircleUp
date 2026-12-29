// node --test services/identity-svc/cognito/configure.test.mjs   (no AWS access)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIENT_NAME, checkOrigin, configure, desiredClient } from './configure.mjs';

const pool = 'ap-south-1_test', origins = ['http://localhost:3000'];

/** A user pool in memory that behaves like the few Cognito calls the script makes. */
function cognito({ pool: settings = {}, clients = [], version = 2 } = {}) {
  const state = { clients: structuredClone(clients), styles: new Set(), writes: [] };
  const find = id => state.clients.find(c => c.ClientId === id);
  const calls = {
    'describe-user-pool': () => ({ UserPool: { AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
      Policies: { PasswordPolicy: { MinimumLength: 12 } }, Domain: 'circleup-dev', ...settings } }),
    'list-user-pool-clients': ({ NextToken }) => (NextToken ? { UserPoolClients: state.clients } : { UserPoolClients: [{ ClientName: 'other', ClientId: 'x' }], NextToken: 'n' }),
    'describe-user-pool-client': ({ ClientId }) => ({ UserPoolClient: find(ClientId) }),
    'create-user-pool-client': ({ UserPoolId, GenerateSecret, ...rest }) => {
      assert.equal(GenerateSecret, false);
      const client = { ...rest, ClientId: 'web1' };
      state.clients.push(client);
      return { UserPoolClient: client };
    },
    'update-user-pool-client': ({ UserPoolId, ...rest }) => { state.clients = state.clients.map(c => (c.ClientId === rest.ClientId ? rest : c)); return {}; },
    'describe-user-pool-domain': () => ({ DomainDescription: { ManagedLoginVersion: version } }),
    'describe-managed-login-branding-by-client': ({ ClientId }) => {
      if (!state.styles.has(ClientId)) throw new Error('ResourceNotFoundException');
      return { ManagedLoginBranding: {} };
    },
    'create-managed-login-branding': ({ ClientId }) => { state.styles.add(ClientId); return {}; },
  };
  const aws = ([name], input) => {
    if (/^(create|update|delete)/.test(name)) state.writes.push(name);
    return calls[name](input);
  };
  return { state, aws };
}

test('a dry run writes nothing', () => {
  const { state, aws } = cognito(), lines = [];
  configure({ aws, pool, origins, apply: false, log: l => lines.push(l) });
  assert.deepEqual(state.writes, []);
  assert.equal(lines.length, 2);
});

test('creates a public code-flow client once', () => {
  const { state, aws } = cognito();
  const result = configure({ aws, pool, origins, apply: true });
  assert.deepEqual(result, { clientId: 'web1', issuer: `https://cognito-idp.ap-south-1.amazonaws.com/${pool}`,
    login: 'https://circleup-dev.auth.ap-south-1.amazoncognito.com' });
  const [client] = state.clients;
  assert.deepEqual([client.AllowedOAuthFlows, client.CallbackURLs, client.LogoutURLs, client.ExplicitAuthFlows],
    [['code'], ['http://localhost:3000/auth/callback'], ['http://localhost:3000/'], ['ALLOW_REFRESH_TOKEN_AUTH']]);
  assert.ok(!client.AllowedOAuthScopes.includes('aws.cognito.signin.user.admin'));
  state.writes.length = 0;
  configure({ aws, pool, origins, apply: true });
  assert.deepEqual(state.writes, [], 'a second run changes nothing');
});

test('repairs a changed client', () => {
  const { state, aws } = cognito({ clients: [{ ...desiredClient(origins), ClientId: 'web1', AllowedOAuthFlows: ['implicit', 'code'] }], version: 1 });
  configure({ aws, pool, origins, apply: true });
  assert.deepEqual([state.writes, state.clients[0].AllowedOAuthFlows], [['update-user-pool-client'], ['code']]);
});

test('stops before any change if the pool or client is not as expected', () => {
  const secret = { ClientName: CLIENT_NAME, ClientId: 'a', ClientSecret: 's' };
  for (const options of [
    { pool: { AdminCreateUserConfig: { AllowAdminCreateUserOnly: false } } }, { pool: { Domain: undefined } },
    { pool: { Policies: { PasswordPolicy: { MinimumLength: 8 } } } }, { clients: [secret] }, { clients: [secret, { ...secret, ClientId: 'b' }] },
  ]) {
    const { state, aws } = cognito(options);
    assert.throws(() => configure({ aws, pool, origins, apply: true }), /nothing was changed/);
    assert.deepEqual(state.writes, []);
  }
});

test('origins must be safe', () => {
  assert.equal(checkOrigin('https://app.example.com'), 'https://app.example.com');
  for (const bad of ['http://app.example.com', 'https://app.example.com/', 'https://a.example/x', 'x', 'javascript:alert(1)']) assert.throws(() => checkOrigin(bad));
});

test('accepts public sign-up when Cognito verifies the address', () => {
  const { state, aws } = cognito({ pool: { AdminCreateUserConfig: { AllowAdminCreateUserOnly: false }, AutoVerifiedAttributes: ['email'] } });
  configure({ aws, pool, origins, apply: true });
  assert.equal(state.clients.length, 1);
});
