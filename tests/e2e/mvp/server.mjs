// Inside Docker: the sign-in stand-in, the built Web app, and a small control port for the test.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { CLIENT, ISSUER, startIdp, token } from './idp.mjs';
const APP = 'http://localhost:3210', GATEWAY = 'https://api-gateway:8080';
await startIdp(APP, '/run/e2e');
http.createServer(async (request, response) => {
  let text = ''; for await (const chunk of request) text += chunk;
  try {
    const input = JSON.parse(text || '{}');
    let result;
    if (request.url === '/token') result = await token(input.name, input.claims, input.options);
    else {
      const reply = await fetch(GATEWAY + input.route, { method: input.method, headers: input.headers, body: input.body && JSON.stringify(input.body) });
      result = { status: reply.status, content: await reply.json().catch(() => undefined) };
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ result }));
  } catch (error) { response.writeHead(500).end(JSON.stringify({ error: `${error.message} ${error.cause?.code ?? ''}` })); }
}).listen(8090);
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '0.0.0.0', '--port', '3210'], { cwd: '/repo/apps/web', stdio: 'inherit',
  env: { ...process.env, APP_ORIGIN: APP, GATEWAY_URL: GATEWAY, OIDC_ISSUER: ISSUER, OIDC_CLIENT_ID: CLIENT, OIDC_CLIENT_SECRET: '' } });
app.on('exit', code => process.exit(code ?? 1));
process.on('SIGTERM', () => { app.kill(); process.exit(0); });
