import type { Schemas } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

export type LiveLocation = Schemas["LiveLocation"];
export interface LiveState { status: "connecting" | "live" | "ended"; people: LiveLocation[]; error?: unknown }

/**
 * Between an answer and the next question. Each answer says anew that this person may see the positions. The gateway's stream says
 * nothing while nobody moves, so on it a dead connection would look like permission.
 */
export const EVERY_MS = 1_500;
/** This long after the last question that was answered, access is unknown, so nothing may be shown. */
export const SILENCE_MS = 4_000;
/** Asking again would not help. */
const FINAL = new Set(["SESSION_EXPIRED", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "FEATURE_DISABLED", "AGE_NOT_ELIGIBLE", "ACCOUNT_NOT_ACTIVE", "ACCOUNT_NOT_REGISTERED", "PERMISSION_DENIED", "NOT_FOUND"]);

/** The current positions, only in memory and only while somebody looks. */
export class LiveFeed {
  readonly #ask: () => Promise<LiveLocation[]>;
  readonly #onChange: (state: LiveState) => void;
  #round = 0;
  #next?: ReturnType<typeof setTimeout>;
  #silence?: ReturnType<typeof setTimeout>;

  constructor(ask: () => Promise<LiveLocation[]>, onChange: (state: LiveState) => void) {
    this.#ask = ask;
    this.#onChange = onChange;
  }

  start(): void {
    this.stop();
    this.#expectWithin(SILENCE_MS);
    void this.#look();
  }

  /** Forgets everything at once. */
  stop(): void {
    this.#round += 1; // Nothing that arrives later counts.
    clearTimeout(this.#next);
    clearTimeout(this.#silence);
    this.#onChange({ status: "connecting", people: [] });
  }

  #expectWithin(milliseconds: number): void {
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => {
      this.#onChange({ status: "connecting", people: [], error: new ApiError(0, "NETWORK", "No answer") });
      // The open question may never be answered.
      this.#round += 1;
      this.#expectWithin(SILENCE_MS);
      void this.#look();
    }, Math.max(0, milliseconds));
  }

  async #look(): Promise<void> {
    clearTimeout(this.#next);
    const round = this.#round;
    const asked = Date.now();
    try {
      const people = await this.#ask();
      if (round !== this.#round) return;
      this.#expectWithin(asked + SILENCE_MS - Date.now());
      this.#onChange({ status: "live", people });
    } catch (error) {
      if (round !== this.#round) return;
      if (error instanceof ApiError && FINAL.has(error.reason)) {
        this.stop();
        return this.#onChange({ status: "ended", people: [], error });
      }
    }
    this.#next = setTimeout(() => void this.#look(), EVERY_MS);
  }
}
