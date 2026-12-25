import { randomUUID } from "expo-crypto";
import createClient, { type Client, type Middleware } from "openapi-fetch";
import { ApiError, toApiError } from "./errors";
import type { components, paths } from "./schema";

export type Schemas = components["schemas"];
export type ApiClient = Client<paths>;

const IDEMPOTENCY_KEY = "Idempotency-Key";
const SAFE = new Set(["GET", "HEAD"]);

/** Every write names its user action, so forgetting the key is a bug and not a silent duplicate. */
const requireIdempotencyKey: Middleware = {
  onRequest({ request }) {
    if (!SAFE.has(request.method) && !request.headers.get(IDEMPOTENCY_KEY)) {
      throw new Error(`${request.method} needs an ${IDEMPOTENCY_KEY}; use an ActionKey`);
    }
  },
};

export function createApiClient(options: { baseUrl: string; fetch: (request: Request) => Promise<Response> }): ApiClient {
  const client = createClient<paths>(options);
  client.use(requireIdempotencyKey);
  return client;
}

/** The body of a successful call. Every failure becomes an ApiError. */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await call;
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    // fetch rejects with TypeError when there is no response at all.
    if (cause instanceof TypeError || (cause as Error | undefined)?.name === "AbortError") {
      throw new ApiError(0, "NETWORK", "Network request failed");
    }
    if (cause instanceof SyntaxError) throw new ApiError(502, "UNAVAILABLE", "Unreadable response");
    throw cause;
  }
  const { response } = result;
  if (!response.ok) throw toApiError(response.status, result.error, response.headers.get("x-request-id") ?? "");
  return result.data as T;
}

/**
 * One idempotency key per user action.
 *
 * A repeat of the same input after an unclear outcome reuses the key. Different input, or a
 * new attempt after a clear outcome, is a new action with a new key.
 */
export class ActionKey {
  #current: { input: string; key: string } | undefined;

  for(input: unknown): string {
    const fingerprint = JSON.stringify(input) ?? "";
    if (this.#current?.input !== fingerprint) this.#current = { input: fingerprint, key: randomUUID() };
    return this.#current!.key;
  }

  settle(error?: unknown): void {
    if (error === undefined || (error instanceof ApiError && !error.isAmbiguous)) this.#current = undefined;
  }
}

/** Header parameters for a write. */
export function withKey(key: string): { "Idempotency-Key": string } {
  return { [IDEMPOTENCY_KEY]: key };
}
