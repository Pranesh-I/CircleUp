// A stand-in for Cognito: hosted sign-in, PKCE, RS256 tokens with Cognito's claims, userInfo and /logout.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

export const HOST = 'https://cognito-idp.test-1.amazonaws.com', ISSUER = `${HOST}/e2e_pool`, CLIENT = 'e2ewebclient';
const keys = await generateKeyPair('RS256'), otherKeys = await generateKeyPair('RS256');
const users = new Map(), codes = new Map(), refresh = new Map(), access = new Map();
const user = name => users.get(name) ?? users.set(name, { sub: randomUUID(), email: `${name}@example.com` }).get(name);

export async function token(name, claims = {}, { wrongKey = false, kid = 'e2e' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const signed = await new SignJWT({ iss: ISSUER, sub: user(name).sub, token_use: 'access', client_id: CLIENT, scope: 'openid email phone',
    auth_time: now, iat: now, exp: now + 3600, jti: randomUUID(), ...claims })
    .setProtectedHeader({ alg: 'RS256', kid }).sign((wrongKey ? otherKeys : keys).privateKey);
  access.set(signed, name);
  return signed;
}

export async function startIdp(appOrigin, dir) {
  const server = https.createServer({ key: fs.readFileSync(`${dir}/idp.key`), cert: fs.readFileSync(`${dir}/idp.crt`) }, async (request, response) => {
    const url = new URL(request.url, HOST);
    let body = ''; for await (const chunk of request) body += chunk;
    const form = new URLSearchParams(body), query = url.searchParams;
    const json = (status, value) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    const to = location => response.writeHead(303, { location }).end();
    switch (url.pathname) {
      case '/e2e_pool/.well-known/openid-configuration': return json(200, {
        issuer: ISSUER, authorization_endpoint: `${HOST}/oauth2/authorize`, token_endpoint: `${HOST}/oauth2/token`,
        userinfo_endpoint: `${HOST}/oauth2/userInfo`, revocation_endpoint: `${HOST}/oauth2/revoke`, jwks_uri: `${ISSUER}/.well-known/jwks.json`,
        response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'] });
      case '/e2e_pool/.well-known/jwks.json': return json(200, { keys: [{ ...(await exportJWK(keys.publicKey)), kid: 'e2e', alg: 'RS256', use: 'sig' }] });
      case '/oauth2/authorize': {
        if (query.get('client_id') !== CLIENT || query.get('redirect_uri') !== `${appOrigin}/auth/callback` || query.get('code_challenge_method') !== 'S256') return json(400, { error: 'invalid_request' });
        if (request.method === 'GET') return response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Sign in</title><form method="post"><label>Username <input name="username"></label><button>Sign in</button></form>');
        const code = randomUUID();
        codes.set(code, { name: form.get('username'), challenge: query.get('code_challenge'), nonce: query.get('nonce'), redirect: query.get('redirect_uri') });
        return to(`${query.get('redirect_uri')}?${new URLSearchParams({ code, state: query.get('state') })}`);
      }
      case '/oauth2/token': {
        if (form.get('client_id') !== CLIENT) return json(400, { error: 'invalid_client' });
        let name, nonce;
        if (form.get('grant_type') === 'refresh_token') name = refresh.get(form.get('refresh_token'));
        else {
          const grant = codes.get(form.get('code')); codes.delete(form.get('code'));
          if (grant && grant.redirect === form.get('redirect_uri') && grant.challenge === createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')) ({ name, nonce } = grant);
        }
        if (!name) return json(400, { error: 'invalid_grant' });
        const renewed = randomUUID(); refresh.set(renewed, name);
        return json(200, { token_type: 'Bearer', expires_in: 3600, access_token: await token(name), refresh_token: renewed,
          id_token: await token(name, { token_use: 'id', client_id: undefined, aud: CLIENT, email: user(name).email, ...(nonce && { nonce }) }) });
      }
      case '/oauth2/userInfo': {
        const name = access.get((request.headers.authorization ?? '').replace('Bearer ', ''));
        return name ? json(200, { sub: user(name).sub, email: user(name).email, email_verified: 'true' }) : json(401, { error: 'invalid_token' });
      }
      case '/oauth2/revoke': refresh.delete(form.get('token')); return json(200, {});
      case '/logout': return query.get('client_id') === CLIENT && query.get('logout_uri') === `${appOrigin}/` ? to(`${appOrigin}/`) : json(400, { error: 'invalid_request' });
      default: return json(404, {});
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(443, '0.0.0.0', resolve); });
  return server;
}
