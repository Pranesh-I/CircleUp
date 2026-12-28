#!/usr/bin/env node
// Configure the web sign-in client in the existing Cognito user pool (CU-020).
//
//   node services/identity-svc/cognito/configure.mjs            show what would change (read-only)
//   node services/identity-svc/cognito/configure.mjs --apply    make the change
//
// Options: --origin http://localhost:3000   public origin of the web app; repeat for more than one
//          --pool ap-south-1_vpSKW3G8p      user pool ID
//
// Needs an AWS session with MFA in this terminal: docs/aws-development.md. The script
// creates or updates one app client and its sign-in page style, and touches nothing
// else: no pool setting, no user, no other client. The client has no secret.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const CLIENT_NAME = 'circleup-dev-web';
const DEFAULT_POOL = 'ap-south-1_vpSKW3G8p';

/** The complete client. Cognito resets every setting that an update leaves out. */
export function desiredClient(origins) {
  return {
    ClientName: CLIENT_NAME,
    AllowedOAuthFlowsUserPoolClient: true,
    AllowedOAuthFlows: ['code'], // PKCE is sent by the web app; the implicit flow stays off
    AllowedOAuthScopes: ['openid', 'email', 'phone'], // not aws.cognito.signin.user.admin, which could change the profile
    SupportedIdentityProviders: ['COGNITO'],
    CallbackURLs: origins.map(o => `${o}/auth/callback`),
    LogoutURLs: origins.map(o => `${o}/`),
    ExplicitAuthFlows: ['ALLOW_REFRESH_TOKEN_AUTH'], // no direct password sign-in
    PreventUserExistenceErrors: 'ENABLED',
    EnableTokenRevocation: true,
    AccessTokenValidity: 60, IdTokenValidity: 60, RefreshTokenValidity: 5,
    TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'minutes', RefreshToken: 'days' },
  };
}

export function checkOrigin(text) {
  let url;
  try { url = new URL(text); } catch { throw new Error(`not an origin: ${text}`); }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.origin !== text || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new Error(`use https, or http for localhost, without a path: ${text}`);
  }
  return text;
}

const normal = value => JSON.stringify(Array.isArray(value) ? [...value].sort()
  : value && typeof value === 'object' ? Object.entries(value).sort() : value);
export const differences = (wanted, actual) => Object.keys(wanted).filter(k => normal(wanted[k]) !== normal(actual?.[k]));

/** `aws(service arguments, input)` returns parsed JSON. Returns what happened, for the caller to print. */
export function configure({ aws, pool, origins, apply, log = () => {} }) {
  const region = pool.split('_')[0];
  const { UserPool: found } = aws(['describe-user-pool'], { UserPoolId: pool });
  const problems = [];
  // Anybody may register (CU-219), so the address must be verified by Cognito: Identity accepts no other.
  if (!found.AdminCreateUserConfig?.AllowAdminCreateUserOnly && !found.AutoVerifiedAttributes?.length) problems.push('the pool allows public sign-up without verifying the address');
  if ((found.Policies?.PasswordPolicy?.MinimumLength ?? 0) < 12) problems.push('the minimum password length is below 12');
  const domain = found.CustomDomain ?? found.Domain;
  if (!domain) problems.push('the pool has no managed-login domain, so there is no hosted sign-in page');
  if (problems.length) throw new Error(`nothing was changed:\n- ${problems.join('\n- ')}`);

  const clients = [];
  for (let token; ;) {
    const page = aws(['list-user-pool-clients'], { UserPoolId: pool, MaxResults: 60, ...(token && { NextToken: token }) });
    clients.push(...page.UserPoolClients.filter(c => c.ClientName === CLIENT_NAME));
    if (!(token = page.NextToken)) break;
  }
  if (clients.length > 1) throw new Error(`nothing was changed: ${clients.length} clients are named ${CLIENT_NAME}`);

  const wanted = desiredClient(origins);
  let id = clients[0]?.ClientId;
  let changed = Object.keys(wanted);
  if (id) {
    const actual = aws(['describe-user-pool-client'], { UserPoolId: pool, ClientId: id }).UserPoolClient;
    if (actual.ClientSecret) throw new Error(`nothing was changed: ${CLIENT_NAME} has a secret, which cannot be removed`);
    changed = differences(wanted, actual);
  }
  log(!id ? `create app client ${CLIENT_NAME}` : changed.length ? `update ${CLIENT_NAME}: ${changed.join(', ')}` : `${CLIENT_NAME} is up to date`);
  if (apply && !id) {
    id = aws(['create-user-pool-client'], { UserPoolId: pool, GenerateSecret: false, ...wanted }).UserPoolClient.ClientId;
  } else if (apply && changed.length) {
    aws(['update-user-pool-client'], { UserPoolId: pool, ClientId: id, ...wanted });
  }

  // The newer managed login shows an error page for a client without a style.
  const version = aws(['describe-user-pool-domain'], { Domain: domain }).DomainDescription?.ManagedLoginVersion;
  if (version === 2) {
    let styled = false;
    if (id) {
      try {
        styled = Boolean(aws(['describe-managed-login-branding-by-client'], { UserPoolId: pool, ClientId: id }).ManagedLoginBranding);
      } catch (error) {
        if (!/ResourceNotFoundException/.test(error.message)) throw error;
      }
    }
    if (!styled) {
      log('create the default sign-in page style for the client');
      if (apply) aws(['create-managed-login-branding'], { UserPoolId: pool, ClientId: id, UseCognitoProvidedValues: true });
    }
  }
  if (apply) {
    const left = differences(wanted, aws(['describe-user-pool-client'], { UserPoolId: pool, ClientId: id }).UserPoolClient);
    if (left.length) throw new Error(`Cognito did not keep these settings: ${left.join(', ')}`);
  }
  return {
    clientId: id, issuer: `https://cognito-idp.${region}.amazonaws.com/${pool}`,
    login: domain.includes('.') ? `https://${domain}` : `https://${domain}.auth.${region}.amazoncognito.com`,
  };
}

function awsCli(region) {
  return (args, input) => {
    const result = spawnSync('aws', ['cognito-idp', ...args, '--region', region, '--output', 'json', '--no-cli-pager',
      '--cli-input-json', JSON.stringify(input)], { encoding: 'utf8' });
    if (result.error) throw new Error(`the AWS CLI did not start: ${result.error.message}`);
    if (result.status !== 0) throw new Error(`aws ${args[0]} failed: ${result.stderr.trim()}`);
    return result.stdout.trim() ? JSON.parse(result.stdout) : {};
  };
}

function main() {
  const args = process.argv.slice(2);
  const origins = [];
  let pool = DEFAULT_POOL, apply = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--apply') apply = true;
    else if (args[i] === '--origin' && args[i + 1]) origins.push(checkOrigin(args[++i]));
    else if (args[i] === '--pool' && /^[a-z0-9-]+_[A-Za-z0-9]+$/.test(args[i + 1] ?? '')) pool = args[++i];
    else throw new Error(`unknown or incomplete option: ${args[i]}`);
  }
  if (!origins.length) origins.push('http://localhost:3000');
  const result = configure({ aws: awsCli(pool.split('_')[0]), pool, origins, apply, log: line => console.log(`${apply ? '' : 'would '}${line}`) });
  console.log(apply
    ? `\nDone. Put these in .env (not secret):\nCOGNITO_ISSUER=${result.issuer}\nCOGNITO_WEB_CLIENT_ID=${result.clientId}\n\nand in apps/web/.env.local:\nOIDC_ISSUER=${result.issuer}\nOIDC_CLIENT_ID=${result.clientId}\n\nSign-in domain: ${result.login}`
    : '\nNothing was changed. Run again with --apply to do it.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try { main(); } catch (error) { console.error(error.message); process.exit(1); }
}
