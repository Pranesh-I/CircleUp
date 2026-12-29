import { createHash, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { checkedToken } from "./jwt.ts";

interface Grant { username: string; nonce: string; challenge: string; redirectUri: string }
type TokenFailure = "invalid_grant" | "unavailable";

/**
 * An OpenID Connect provider for tests. It enforces what a real one would: exact redirect
 * URIs, S256 PKCE, single-use codes and rotating refresh tokens. Any username can sign in.
 */
export class FakeOidc {
  readonly clientId = "circleup-admin-test";
  origin = "";
  /** Seconds. Kept per user, so that tests can run in parallel. */
  readonly tokenLifetime = new Map<string, number>();
  /** Answer refresh requests of this user with a failure. */
  readonly refreshFailure = new Map<string, TokenFailure>();
  /** Change the ID token's claims to test what the client accepts. */
  idTokenOverrides: Record<string, unknown> = {};
  signWithWrongKey = false;
  refreshCalls = 0;
  readonly revoked: string[] = [];
  /** Answers to the next revocation requests, one each. Then revocation works. */
  readonly revokeFailures: ("unavailable" | "throttled" | "refused" | "disconnect")[] = [];
  revokeCalls = 0;

  readonly #appOrigin: string;
  readonly #codes = new Map<string, Grant>();
  readonly #refreshTokens = new Map<string, string>();
  readonly #blockedAccessTokens = new Set<string>();
  readonly #keys = generateKeyPair("RS256");
  readonly #wrongKeys = generateKeyPair("RS256");
  #server?: http.Server;

  constructor(appOrigin: string) {
    this.#appOrigin = appOrigin;
  }

  async start(port = 0): Promise<this> {
    this.#server = http.createServer((request, response) => {
      this.#handle(request, response).catch((error) => {
        console.error("fake OIDC:", error);
        response.writeHead(500).end();
      });
    });
    this.#server.keepAliveTimeout = 120_000; // Longer than any pause between a test's requests.
    await new Promise<void>((resolve) => this.#server!.listen(port, "127.0.0.1", resolve));
    this.origin = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    this.#server?.closeAllConnections();
    await new Promise((resolve) => this.#server?.close(resolve));
  }

  /** The user of a valid access token. */
  async userOf(accessToken: string): Promise<string | undefined> {
    if (this.#blockedAccessTokens.has(accessToken)) return undefined;
    try {
      const { payload } = await jwtVerify(accessToken, (await this.#keys).publicKey, { issuer: this.origin });
      return payload.token_use === "access" ? payload.sub : undefined;
    } catch {
      return undefined;
    }
  }

  /** Reject this access token from now on, although it has not expired. */
  blockAccessToken(token: string): void {
    this.#blockedAccessTokens.add(token);
  }

  /** What the login form does. Returns the callback URL. */
  authorize(authorizationUrl: URL, username: string): URL {
    const query = authorizationUrl.searchParams;
    const callback = new URL(query.get("redirect_uri")!);
    const code = randomUUID();
    this.#codes.set(code, {
      username, nonce: query.get("nonce") ?? "", challenge: query.get("code_challenge")!, redirectUri: callback.href,
    });
    callback.search = new URLSearchParams({ code, state: query.get("state") ?? "" }).toString();
    return callback;
  }

  async #handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const url = new URL(request.url!, this.origin);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    const json = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
    };
    const redirect = (to: string) => { response.writeHead(303, { location: to }).end(); };

    switch (`${request.method} ${url.pathname}`) {
      case "GET /.well-known/openid-configuration":
        return json(200, {
          issuer: this.origin,
          authorization_endpoint: `${this.origin}/authorize`,
          token_endpoint: `${this.origin}/token`,
          revocation_endpoint: `${this.origin}/revoke`,
          end_session_endpoint: `${this.origin}/logout`,
          jwks_uri: `${this.origin}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
          code_challenge_methods_supported: ["S256"],
        });
      case "GET /jwks":
        return json(200, { keys: [{ ...(await exportJWK((await this.#keys).publicKey)), kid: "test", alg: "RS256", use: "sig" }] });
      case "GET /authorize":
      case "POST /authorize": {
        const query = url.searchParams;
        const valid = query.get("client_id") === this.clientId
          && query.get("redirect_uri") === `${this.#appOrigin}/auth/callback`
          && query.get("response_type") === "code"
          && query.get("code_challenge_method") === "S256"
          && query.get("scope")?.split(" ").includes("openid");
        if (!valid) return json(400, { error: "invalid_request" });
        if (request.method === "GET") {
          response.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><html lang="en"><title>Test sign-in</title>
            <h1>Test identity provider</h1><form method="post"><label>Username <input name="username" required></label>
            <button>Sign in</button> <button name="deny" value="1" formnovalidate>Cancel</button></form></html>`);
          return;
        }
        if (form.get("deny")) {
          const state = query.get("state") ?? "";
          return redirect(`${query.get("redirect_uri")}?${new URLSearchParams({ error: "access_denied", state })}`);
        }
        return redirect(this.authorize(url, form.get("username")!).href);
      }
      case "POST /token":
        return this.#token(form, json);
      case "POST /revoke": {
        this.revokeCalls += 1;
        const failure = this.revokeFailures.shift();
        if (failure === "disconnect") { request.socket.destroy(); return; }
        // A provider may repeat the token in its answer. It must not reach a log.
        if (failure === "refused") return json(400, { error: "invalid_client", error_description: `bad ${form.get("token")}` });
        if (failure) return json(failure === "throttled" ? 429 : 503, { error: "temporarily_unavailable" });
        this.revoked.push(form.get("token")!);
        this.#refreshTokens.delete(form.get("token")!);
        return json(200, {});
      }
      case "GET /logout": {
        const target = url.searchParams.get("post_logout_redirect_uri");
        if (target !== `${this.#appOrigin}/`) return json(400, { error: "invalid_request" });
        return redirect(target);
      }
      default:
        return json(404, {});
    }
  }

  async #token(form: URLSearchParams, json: (status: number, body: unknown) => void): Promise<void> {
    if (form.get("client_id") !== this.clientId) return json(401, { error: "invalid_client" });
    let username: string;
    let nonce: string | undefined;
    if (form.get("grant_type") === "refresh_token") {
      this.refreshCalls += 1;
      const token = form.get("refresh_token")!;
      const owner = this.#refreshTokens.get(token);
      if (!owner) return json(400, { error: "invalid_grant" });
      const failure = this.refreshFailure.get(owner);
      if (failure) return json(failure === "unavailable" ? 503 : 400, { error: failure === "unavailable" ? "temporarily_unavailable" : failure });
      this.#refreshTokens.delete(token);
      username = owner;
    } else {
      const grant = this.#codes.get(form.get("code") ?? "");
      this.#codes.delete(form.get("code") ?? "");
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!grant || grant.challenge !== challenge || grant.redirectUri !== form.get("redirect_uri")) {
        return json(400, { error: "invalid_grant" });
      }
      ({ username, nonce } = grant);
    }
    const lifetime = this.tokenLifetime.get(username) ?? 3600;
    const sign = async (claims: Record<string, unknown>, privateKey: CryptoKey) => checkedToken(await new SignJWT({
      iss: this.origin, sub: username, jti: randomUUID(), exp: Math.floor(Date.now() / 1000) + lifetime, ...claims,
    }).setProtectedHeader({ alg: "RS256", kid: "test" }).setIssuedAt().sign(privateKey));
    const { privateKey } = await this.#keys;
    const refreshToken = randomUUID();
    this.#refreshTokens.set(refreshToken, username);
    json(200, {
      token_type: "Bearer",
      expires_in: lifetime,
      access_token: await sign({ token_use: "access", client_id: this.clientId }, privateKey),
      refresh_token: refreshToken,
      id_token: await sign({ aud: this.clientId, ...(nonce && { nonce }), ...this.idTokenOverrides },
        this.signWithWrongKey ? (await this.#wrongKeys).privateKey : privateKey),
    });
  }
}
