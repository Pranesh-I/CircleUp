import { type Exact, isThere } from "@/events/circle-day";
import { ApiError } from "@/lib/api/errors";
import type { Position } from "./places";

/** Somebody on the way to an event, who shares their location for that. */
export interface Goal { groupId: string; eventId: string; sessionId: string; spot: Exact }
export interface Ports {
  /** Whether this phone still sends for this session. */
  isSending(sessionId: string): boolean;
  arrive(goal: Goal): Promise<unknown>;
  stop(sessionId: string): Promise<unknown>;
}
const AGAIN_MS = 10_000;

/**
 * Notices from the positions that this phone sends anyway that it has arrived. Then sharing stops by itself. Like Sharing it needs
 * no timer, so it also works with the screen off. Only in memory: the page of the event sets it again.
 */
export class Arrival {
  readonly #ports: Ports;
  #goal?: Goal;
  #nextTry = 0;
  constructor(ports: Ports) { this.#ports = ports; }

  watch(goal: Goal): void {
    if (goal.sessionId !== this.#goal?.sessionId || goal.eventId !== this.#goal.eventId) this.#nextTry = 0;
    this.#goal = goal;
  }
  forget(): void { this.#goal = undefined; }

  async take(position: Position): Promise<void> {
    const goal = this.#goal;
    if (!goal) return;
    if (!this.#ports.isSending(goal.sessionId)) return this.forget();
    if (!isThere(position, goal.spot) || Date.now() < this.#nextTry) return;
    this.#nextTry = Date.now() + AGAIN_MS;
    try {
      await this.#ports.arrive(goal);
    } catch (error) {
      // Also when the event is over: nobody has to be found any more. Anything else is tried again with a later position.
      if (!(error instanceof ApiError) || error.isAmbiguous || error.status === 401 || error.status === 429) return;
    }
    try {
      await this.#ports.stop(goal.sessionId);
      if (this.#goal === goal) this.forget();
    } catch { /* Tried again with a later position. Arriving twice changes nothing. */ }
  }
}
