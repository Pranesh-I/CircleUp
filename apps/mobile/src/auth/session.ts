import { ApiError } from "@/lib/api/errors";
import { OidcError, type Tokens } from "./oidc";

const EXPIRY_MARGIN_MS = 30_000;
const TIMEOUT_MS = 15_000;
const sessionExpired = () => new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");

export interface TokenStore { load(): Promise<Tokens | undefined>; save(tokens: Tokens): Promise<void>; clear(): Promise<void> }

/** The signed-in person on this phone. Tokens live in the phone's protected storage and in memory, and go only to the gateway. */
export class Session {
  readonly #store: TokenStore;
  readonly #renew: (refreshToken: string) => Promise<Tokens>;
  readonly #listeners = new Set<() => void>();
  #tokens?: Tokens;
  #refreshing?: Promise<Tokens>;
  /** Counts sign-ins and sign-outs, so that a late refresh cannot bring back an earlier person. */
  #generation = 0;
  state: "loading" | "signed-out" | "signed-in" = "loading";
  /** The session ended without the person asking for it. */
  hasExpired = false;

  constructor(store: TokenStore, renew: (refreshToken: string) => Promise<Tokens>) {
    this.#store = store;
    this.#renew = renew;
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  async restore(): Promise<void> {
    const generation = this.#generation;
    const tokens = await this.#store.load().catch(() => undefined); // Unreadable after a change of the phone's lock: sign in again.
    if (generation !== this.#generation) return;
    this.#tokens = tokens;
    this.#set(tokens ? "signed-in" : "signed-out");
  }

  async begin(tokens: Tokens): Promise<void> {
    this.#generation += 1;
    this.#refreshing = undefined;
    this.#tokens = tokens;
    this.hasExpired = false;
    await this.#store.save(tokens);
    this.#set("signed-in");
  }

  /** Returns the refresh token, so that the caller can revoke it. */
  async end(hasExpired = false): Promise<string | undefined> {
    const refreshToken = this.#tokens?.refreshToken;
    this.#generation += 1;
    this.#refreshing = undefined;
    this.#tokens = undefined;
    this.hasExpired = hasExpired;
    this.#set("signed-out");
    await this.#store.clear();
    return refreshToken;
  }

  /** A usable access token. `rejected` is one that the gateway has just refused. */
  async token(rejected?: string): Promise<string> {
    const tokens = this.#tokens;
    if (!tokens) throw sessionExpired();
    const isRejected = tokens.accessToken === rejected;
    if (!isRejected && tokens.expiresAt - Date.now() > EXPIRY_MARGIN_MS) return tokens.accessToken;
    if (!tokens.refreshToken) {
      await this.end(true);
      throw sessionExpired();
    }
    // One at a time: a refresh token that changes with each use works only once.
    this.#refreshing ??= this.#refresh(tokens.refreshToken);
    return (await this.#refreshing).accessToken;
  }

  async #refresh(refreshToken: string): Promise<Tokens> {
    const generation = this.#generation;
    try {
      const tokens = await this.#renew(refreshToken);
      if (generation !== this.#generation) throw sessionExpired();
      this.#tokens = tokens;
      await this.#store.save(tokens);
      return tokens;
    } catch (error) {
      if (!(error instanceof OidcError)) throw error;
      if (error.kind === "unavailable") throw new ApiError(503, "UNAVAILABLE", "Sign-in service unavailable");
      if (generation === this.#generation) await this.end(true);
      throw sessionExpired();
    } finally {
      if (generation === this.#generation) this.#refreshing = undefined;
    }
  }

  /** Call the gateway as the signed-in person. */
  fetch = async (request: Request): Promise<Response> => {
    const token = await this.token();
    const again = request.clone();
    const response = await send(request, token);
    if (response.status !== 401) return response;
    // The gateway authenticates before doing anything, so repeating even a write is safe.
    const retried = await send(again, await this.token(token));
    if (retried.status !== 401) return retried;
    await this.end(true);
    throw sessionExpired();
  };

  #set(state: Session["state"]): void {
    this.state = state;
    for (const listener of this.#listeners) listener();
  }
}

async function send(request: Request, token: string): Promise<Response> {
  request.headers.set("Authorization", `Bearer ${token}`);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    return await fetch(request, { signal: stop.signal });
  } catch (error) {
    throw stop.signal.aborted ? new ApiError(504, "DEADLINE_EXCEEDED", "The request took too long") : error;
  } finally {
    clearTimeout(timer);
  }
}
