import type { Schemas } from "./api/client";
import { ApiError, toApiError } from "./api/errors";

export type LiveLocation = Schemas["LiveLocation"];
/** One message of /api/location/{groupId}/stream. */
export interface LiveMessage { updated?: LiveLocation; ended?: string; alive?: true; closed?: string }

/** The server says something twice a second. After this long without a word, access is unknown, so nothing may be shown. */
export const SILENCE_MS = 2_000;
const RETRY_MS = [1_000, 2_000, 4_000, 8_000, 15_000];
/** Trying again would not help. */
const FINAL = new Set([
  "SESSION_EXPIRED", "CSRF_REJECTED", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "FEATURE_DISABLED", "AGE_NOT_ELIGIBLE", "ACCOUNT_NOT_ACTIVE",
  "ACCOUNT_NOT_REGISTERED", "PERMISSION_DENIED", "NOT_FOUND", "NOT_IMPLEMENTED", "REPLACED",
]);

export interface LiveState { status: "connecting" | "live" | "ended"; people: LiveLocation[]; error?: ApiError }

/** Current positions for as long as the server confirms, again and again, that this person may see them. Only in memory. */
export class LiveFeed {
  readonly #open: (signal: AbortSignal) => Promise<Response>;
  readonly #onChange: (state: LiveState) => void;
  #people = new Map<string, LiveLocation>();
  #connection?: AbortController;
  #silence?: ReturnType<typeof setTimeout>;
  #retry?: ReturnType<typeof setTimeout>;
  #failures = 0;

  constructor(open: (signal: AbortSignal) => Promise<Response>, onChange: (state: LiveState) => void) {
    this.#open = open;
    this.#onChange = onChange;
  }

  start(): void {
    this.stop();
    this.#failures = 0;
    this.#tell("connecting");
    void this.#connect();
  }

  /** Forgets everything at once. */
  stop(): void {
    clearTimeout(this.#silence);
    clearTimeout(this.#retry);
    this.#connection?.abort();
    this.#connection = undefined;
    this.#people = new Map();
  }

  #tell(status: LiveState["status"], error?: ApiError): void {
    this.#onChange({ status, people: [...this.#people.values()], error });
  }

  async #connect(): Promise<void> {
    const connection = new AbortController();
    this.#connection = connection;
    let reason = "UNAVAILABLE";
    try {
      const response = await this.#open(connection.signal);
      if (!response.ok || !response.body) throw toApiError(response.status, await response.json().catch(() => undefined));
      reason = await this.#read(response.body, connection);
    } catch (error) {
      reason = error instanceof ApiError ? error.reason : "NETWORK";
    }
    if (this.#connection !== connection) return; // Stopped, or cut by the silence.
    this.#lost(reason);
  }

  async #read(body: ReadableStream<Uint8Array>, connection: AbortController): Promise<string> {
    const reader = body.pipeThrough(new TextDecoderStream() as unknown as TransformStream<Uint8Array, string>).getReader();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (this.#connection !== connection || done) return "UNAVAILABLE";
      text += value;
      const messages = text.split("\n\n");
      text = messages.pop()!;
      for (const message of messages) {
        const parsed = JSON.parse(message.replace(/^data: /, "")) as LiveMessage;
        if (parsed.closed) return parsed.closed;
        this.#take(parsed);
      }
      clearTimeout(this.#silence);
      this.#silence = setTimeout(() => this.#lost("NETWORK"), SILENCE_MS);
    }
  }

  #take({ updated, ended }: LiveMessage): void {
    const isFirst = this.#failures >= 0;
    this.#failures = -1; // Connected.
    if (updated) this.#people.set(updated.sessionId, updated);
    if (ended) this.#people.delete(ended);
    if (updated || ended || isFirst) this.#tell("live");
  }

  #lost(reason: string): void {
    clearTimeout(this.#silence);
    this.#connection?.abort();
    this.#connection = undefined;
    if (reason === "RENEW") {
      // The access token has ended, not the access. If the answer takes longer than the usual silence, forget them too.
      this.#silence = setTimeout(() => { this.#people = new Map(); this.#tell("connecting"); }, SILENCE_MS);
      this.#failures = 0;
      void this.#connect();
      return;
    }
    this.#people = new Map();
    const error = new ApiError(reason === "SESSION_EXPIRED" ? 401 : reason === "NETWORK" ? 0 : 503, reason, "The live positions ended");
    if (FINAL.has(reason)) return this.#tell("ended", error);
    this.#failures = Math.max(this.#failures, 0);
    const wait = RETRY_MS[Math.min(this.#failures, RETRY_MS.length - 1)]!;
    this.#failures += 1;
    this.#tell("connecting", error);
    this.#retry = setTimeout(() => void this.#connect(), wait);
  }
}
