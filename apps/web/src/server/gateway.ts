import "server-only";
import { type ApiClient, createApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { config } from "./config";
import { logFailure } from "./log";
import { OidcError, refreshTokens, revoke } from "./oidc";
import { sessions } from "./session";
import type { Tokens } from "./session-store";

const TIMEOUT_MS = 10_000;
/** Refresh this long before expiry, so that a token does not expire on the way. */
const EXPIRY_MARGIN_MS = 30_000;
const RETRY_DELAY_MS = 200;

const sessionExpired = () => new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");

// One refresh at a time per session: a rotated refresh token works only once.
const shared = globalThis as typeof globalThis & { circleupRefreshes?: Map<string, Promise<Tokens>> };
const refreshes = (shared.circleupRefreshes ??= new Map());

async function refresh(sessionId: string, refreshToken: string): Promise<Tokens> {
  let tokens: Tokens;
  try {
    tokens = await refreshTokens(refreshToken);
  } catch (error) {
    if (!(error instanceof OidcError)) throw error;
    logFailure("token_refresh_failed", { kind: error.kind });
    if (error.kind === "unavailable") throw new ApiError(503, "UNAVAILABLE", "Sign-in service unavailable");
    await sessions().delete(sessionId);
    throw sessionExpired();
  }
  if (!(await sessions().setTokens(sessionId, tokens))) {
    // Signed out while refreshing. The new grant must not outlive the session.
    // Not awaited: repeating it can take a while, and it never throws.
    if (tokens.refreshToken) void revoke(tokens.refreshToken);
    throw sessionExpired();
  }
  return tokens;
}

/** Usable tokens. `rejected` is one the gateway has just refused. */
export async function usableTokens(sessionId: string, rejected?: string): Promise<Tokens> {
  const session = await sessions().peek(sessionId); // Whoever read the cookie has counted the activity.
  if (!session) throw sessionExpired();
  const { tokens } = session;
  const isRejected = tokens.accessToken === rejected;
  if (!isRejected && tokens.expiresAt - Date.now() > EXPIRY_MARGIN_MS) return tokens;
  if (!tokens.refreshToken) {
    if (!isRejected && tokens.expiresAt > Date.now()) return tokens;
    await sessions().delete(sessionId);
    throw sessionExpired();
  }
  let pending = refreshes.get(sessionId);
  if (!pending) {
    pending = refresh(sessionId, tokens.refreshToken).finally(() => refreshes.delete(sessionId));
    refreshes.set(sessionId, pending);
  }
  try {
    return await pending;
  } catch (error) {
    // The provider is down, but the current token still has some seconds left.
    if (error instanceof ApiError && error.status === 503 && !isRejected && tokens.expiresAt > Date.now()) return tokens;
    throw error;
  }
}

async function send(request: Request, body: ArrayBuffer | undefined, token: string): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.set("Authorization", `Bearer ${token}`);
  try {
    return await fetch(request.url, {
      method: request.method, headers, body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = (error as Error).name === "TimeoutError";
    logFailure("gateway_unreachable", { timedOut: String(timedOut), code: ((error as Error).cause as { code?: string } | undefined)?.code });
    throw timedOut ? new ApiError(504, "DEADLINE_EXCEEDED", "The request took too long") : new ApiError(503, "UNAVAILABLE", "Service temporarily unavailable");
  }
}

/** Reads are repeated once. A write is not: only the person can decide that, with the same key. */
async function sendWithRetry(request: Request, body: ArrayBuffer | undefined, token: string): Promise<Response> {
  if (request.method !== "GET") return send(request, body, token);
  const first = await send(request, body, token).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 503) return undefined;
    throw error;
  });
  if (first && first.status !== 503) return first;
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  return send(request, body, token);
}

/** Call the gateway as the signed-in person, refreshing the access token when needed. */
export async function gatewayFetch(sessionId: string, request: Request): Promise<Response> {
  const body = request.body ? await request.arrayBuffer() : undefined;
  const token = (await usableTokens(sessionId)).accessToken;
  const response = await sendWithRetry(request, body, token);
  if (response.status !== 401) return response;
  // The gateway authenticates before doing anything, so repeating even a write is safe.
  const retried = await sendWithRetry(request, body, (await usableTokens(sessionId, token)).accessToken);
  if (retried.status !== 401) return retried;
  await sessions().delete(sessionId);
  throw sessionExpired();
}

export function gatewayApi(sessionId: string): ApiClient {
  return createApiClient({ baseUrl: config().gatewayUrl, fetch: (request) => gatewayFetch(sessionId, request) });
}
