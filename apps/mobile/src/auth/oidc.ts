/** Sign-in with the system browser: authorization code with PKCE. The app never sees the password, and has no client secret. */
export interface Tokens { accessToken: string; refreshToken?: string; expiresAt: number }
export interface Provider { authorization: string; token: string; revocation?: string }
export interface Attempt { state: string; nonce: string; verifier: string }

/** `rejected`: the provider said no, and asking again will not help. */
export class OidcError extends Error {
  readonly kind: "denied" | "rejected" | "unavailable";
  constructor(kind: "denied" | "rejected" | "unavailable") {
    super(`identity provider: ${kind}`);
    this.name = "OidcError";
    this.kind = kind;
  }
}

export const CALLBACK = "circleup://auth/callback";
const TIMEOUT_MS = 10_000;

async function ask(url: string, init?: RequestInit): Promise<Response> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: stop.signal });
  } catch {
    throw new OidcError("unavailable");
  } finally {
    clearTimeout(timer);
  }
}

export async function discover(issuer: string): Promise<Provider> {
  const response = await ask(`${issuer}/.well-known/openid-configuration`);
  const found = response.ok ? await response.json().catch(() => undefined) as Record<string, unknown> | undefined : undefined;
  const [authorization, token, revocation] = ["authorization_endpoint", "token_endpoint", "revocation_endpoint"].map((name) => found?.[name]);
  // The document must speak for this issuer, and every address must be protected.
  const isSafe = (value: unknown): value is string => typeof value === "string" && value.startsWith("https://");
  if (found?.issuer !== issuer || !isSafe(authorization) || !isSafe(token)) throw new OidcError("unavailable");
  return { authorization, token, revocation: isSafe(revocation) ? revocation : undefined };
}

export function authorizationUrl(provider: Provider, clientId: string, attempt: Attempt, challenge: string): string {
  const query = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: CALLBACK, scope: "openid email phone",
    state: attempt.state, nonce: attempt.nonce, code_challenge: challenge, code_challenge_method: "S256",
  });
  return `${provider.authorization}?${query.toString()}`;
}

/** The code from the address that the browser returned to. Another app could send such an address too, so the state must fit. */
export function readCallback(url: string, attempt: Attempt): string {
  const [address, query = ""] = url.split("#")[0]!.split("?");
  if (address !== CALLBACK) throw new OidcError("rejected");
  const answer = new Map(query.split("&").map((pair) => {
    const [name = "", value = ""] = pair.split("=");
    return [decodeURIComponent(name), decodeURIComponent(value.replaceAll("+", " "))] as const;
  }));
  if (answer.get("state") !== attempt.state) throw new OidcError("rejected");
  const error = answer.get("error");
  if (error) throw new OidcError(error === "access_denied" ? "denied" : error === "server_error" || error === "temporarily_unavailable" ? "unavailable" : "rejected");
  const code = answer.get("code");
  if (!code) throw new OidcError("rejected");
  return code;
}

async function requestTokens(provider: Provider, form: Record<string, string>): Promise<Tokens & { idToken?: string }> {
  const response = await ask(provider.token, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(form).toString(),
  });
  // A 4xx is the provider's decision, except for throttling.
  if (!response.ok) throw new OidcError(response.status < 500 && response.status !== 429 ? "rejected" : "unavailable");
  const body = await response.json().catch(() => undefined) as Record<string, unknown> | undefined;
  if (typeof body?.access_token !== "string") throw new OidcError("unavailable");
  return {
    accessToken: body.access_token, expiresAt: Date.now() + (typeof body.expires_in === "number" ? body.expires_in : 300) * 1000,
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : form.refresh_token,
    idToken: typeof body.id_token === "string" ? body.id_token : undefined,
  };
}

function claimsOf(jwt: string): Record<string, unknown> {
  try {
    return JSON.parse(atob(jwt.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/"))) as Record<string, unknown>;
  } catch {
    throw new OidcError("rejected");
  }
}

/**
 * The ID token comes straight from the provider over TLS, which OpenID Connect (3.1.3.7) accepts instead of checking its signature.
 * It is only used to tie the answer to this attempt, and then dropped. The server verifies the access token on every request.
 */
export async function exchangeCode(provider: Provider, issuer: string, clientId: string, code: string, attempt: Attempt): Promise<Tokens> {
  const { idToken, ...tokens } = await requestTokens(provider, {
    grant_type: "authorization_code", client_id: clientId, redirect_uri: CALLBACK, code, code_verifier: attempt.verifier,
  });
  const claims = claimsOf(idToken ?? "");
  if (claims.nonce !== attempt.nonce || claims.iss !== issuer || claims.aud !== clientId) throw new OidcError("rejected");
  return tokens;
}

export async function refresh(provider: Provider, clientId: string, refreshToken: string): Promise<Tokens> {
  const { idToken: _, ...tokens } = await requestTokens(provider, { grant_type: "refresh_token", client_id: clientId, refresh_token: refreshToken });
  return tokens;
}

/** Best effort: signing out must work without a connection. */
export async function revoke(provider: Provider, clientId: string, refreshToken: string): Promise<void> {
  if (!provider.revocation) return;
  await ask(provider.revocation, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId, token: refreshToken }).toString(),
  }).catch(() => undefined);
}
