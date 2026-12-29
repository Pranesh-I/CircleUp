import "server-only";
import * as client from "openid-client";
import { config } from "./config";
import { logFailure } from "./log";
import type { Tokens } from "./session-store";

/** What one sign-in attempt must prove on return. Kept in a short-lived HttpOnly cookie. */
export interface LoginAttempt {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
}

/** `rejected`: the provider said no, and asking again will not help. */
export type OidcFailure = "denied" | "rejected" | "unavailable";

export class OidcError extends Error {
  readonly kind: OidcFailure;
  constructor(kind: OidcFailure, cause: unknown) {
    super(`identity provider: ${kind}`, { cause });
    this.name = "OidcError";
    this.kind = kind;
  }
}

function classify(error: unknown): OidcError {
  if (error instanceof client.AuthorizationResponseError) {
    if (error.error === "access_denied") return new OidcError("denied", error);
    const temporary = error.error === "server_error" || error.error === "temporarily_unavailable";
    return new OidcError(temporary ? "unavailable" : "rejected", error);
  }
  // A 4xx with an OAuth error body is the provider's decision, except for throttling.
  if (error instanceof client.ResponseBodyError) {
    return new OidcError(error.status < 500 && error.status !== 429 ? "rejected" : "unavailable", error);
  }
  const code = (error as { code?: string }).code;
  const noAnswer = error instanceof TypeError || code === "OAUTH_TIMEOUT" || code === "OAUTH_ABORT"
    || code === "OAUTH_RESPONSE_IS_NOT_CONFORM" || code === "OAUTH_RESPONSE_IS_NOT_JSON";
  return new OidcError(noAnswer ? "unavailable" : "rejected", error);
}

let discovered: Promise<client.Configuration> | undefined;

async function provider(): Promise<client.Configuration> {
  const { issuer, clientId, clientSecret } = config().oidc;
  discovered ??= client.discovery(
    new URL(issuer), clientId, undefined,
    clientSecret ? client.ClientSecretPost(clientSecret) : client.None(),
    {
      timeout: 10,
      execute: [
        client.enableNonRepudiationChecks, // Verify ID token signatures, not only TLS.
        ...(issuer.startsWith("http:") ? [client.allowInsecureRequests] : []), // config() allows this on loopback only
      ],
    },
  );
  try {
    return await discovered;
  } catch (error) {
    discovered = undefined; // Try again on the next request.
    throw classify(error);
  }
}

function toTokens(response: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers, previousRefreshToken?: string): Tokens {
  return {
    accessToken: response.access_token,
    // Providers that rotate refresh tokens return a new one; others return none.
    refreshToken: response.refresh_token ?? previousRefreshToken,
    expiresAt: Date.now() + (response.expiresIn() ?? 300) * 1000,
  };
}

export function callbackUrl(): string {
  return `${config().appOrigin}/auth/callback`;
}

export async function beginLogin(returnTo: string): Promise<{ url: URL; attempt: LoginAttempt }> {
  const oidc = await provider();
  const attempt = {
    state: client.randomState(),
    nonce: client.randomNonce(),
    verifier: client.randomPKCECodeVerifier(),
    returnTo,
  };
  const url = client.buildAuthorizationUrl(oidc, {
    redirect_uri: callbackUrl(),
    scope: config().oidc.scopes,
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: await client.calculatePKCECodeChallenge(attempt.verifier),
    code_challenge_method: "S256",
  });
  return { url, attempt };
}

/** Exchange the code after checking state, PKCE, and the ID token's signature, issuer, audience and nonce. */
export async function finishLogin(query: string, attempt: LoginAttempt): Promise<Tokens> {
  const oidc = await provider();
  try {
    return toTokens(await client.authorizationCodeGrant(oidc, new URL(`${callbackUrl()}${query}`), {
      expectedState: attempt.state,
      expectedNonce: attempt.nonce,
      pkceCodeVerifier: attempt.verifier,
      idTokenExpected: true,
    }));
  } catch (error) {
    throw classify(error);
  }
}

export async function refreshTokens(refreshToken: string): Promise<Tokens> {
  const oidc = await provider();
  try {
    return toTokens(await client.refreshTokenGrant(oidc, refreshToken), refreshToken);
  } catch (error) {
    throw classify(error);
  }
}

const REVOKE_RETRY_DELAYS_MS = [500, 2_000, 8_000];

/** Why a call failed, from fixed names and codes only. Messages and causes can contain addresses or tokens. */
function reasonOf(error: OidcError): Record<string, string | number | undefined> {
  const cause = error.cause as { name?: unknown; code?: unknown; status?: unknown; error?: unknown; cause?: { code?: unknown } } | undefined;
  const plain = (value: unknown) => (typeof value === "string" && /^[A-Za-z_]{1,60}$/.test(value) ? value : undefined);
  return {
    kind: error.kind, error: plain(cause?.name), code: plain(cause?.code) ?? plain(cause?.cause?.code), oauth: plain(cause?.error),
    status: typeof cause?.status === "number" ? cause.status : undefined,
  };
}

/**
 * End the provider's grant. Best effort: signing out here must work while the provider is down.
 * A temporary failure is tried again a few times; a refusal is not. The token exists only in this process,
 * so a restart in between loses the rest of the attempts. Never throws.
 */
export async function revoke(refreshToken: string, retryDelays: readonly number[] = REVOKE_RETRY_DELAYS_MS): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const oidc = await provider();
      if (oidc.serverMetadata().revocation_endpoint) await client.tokenRevocation(oidc, refreshToken);
      else logFailure("token_revocation_failed", { kind: "unsupported", attempt, final: "yes" });
      return;
    } catch (error) {
      const failure = error instanceof OidcError ? error : classify(error);
      const delay = failure.kind === "unavailable" ? retryDelays[attempt - 1] : undefined;
      logFailure("token_revocation_failed", { ...reasonOf(failure), attempt, final: delay === undefined ? "yes" : "no" });
      if (delay === undefined) return;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/** Where the browser ends the provider's own session, or undefined if that is not possible. */
export async function signOutUrl(): Promise<URL | undefined> {
  const { appOrigin, oidc: { issuer, clientId } } = config();
  try {
    const oidc = await provider();
    if (new URL(issuer).hostname.startsWith("cognito-idp.")) {
      // Cognito's sign-out endpoint has its own parameters and sits next to the authorization endpoint.
      const url = new URL("/logout", oidc.serverMetadata().authorization_endpoint);
      url.search = new URLSearchParams({ client_id: clientId, logout_uri: `${appOrigin}/` }).toString();
      return url;
    }
    if (!oidc.serverMetadata().end_session_endpoint) return undefined;
    return client.buildEndSessionUrl(oidc, { post_logout_redirect_uri: `${appOrigin}/` });
  } catch {
    return undefined;
  }
}
