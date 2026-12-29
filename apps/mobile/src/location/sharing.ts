import { ApiError } from "@/lib/api/errors";
import type { Position } from "./places";

export interface Shared { sessionId: string; groupId: string; groupName: string; expireTime: string }
export interface SharingState {
  sharing: Shared[];
  /** The ones that this phone sends its position to. Others were started elsewhere, or before the app was closed. */
  sending: ReadonlySet<string>;
  /** "device": this phone does not say where it is. "refused": the server did not take the position. */
  problem?: "device" | "refused";
}
export interface Ports {
  publish(one: Shared, sequence: string, position: Position): Promise<unknown>;
  stop(one: Shared): Promise<unknown>;
  /** From now on the phone calls `take`, also while the app is in the background. */
  startDevice(): Promise<void>;
  stopDevice(): Promise<void>;
}

/** The server takes one position every 5 seconds. The phone reports a little irregularly. */
const SEND_EVERY_MS = 4_800;
/** After this long an answer is no longer expected. In the background a timer would not run. */
const GIVE_UP_MS = 20_000;
const ENDED = new Set(["SHARING_ENDED", "NOT_FOUND", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "FEATURE_DISABLED"]);

interface Sent { at: number; sequence: number; lead: number; isWaiting: boolean }

/**
 * One's own sharing, only in memory. Everything here is driven by the positions that the phone reports, and by no timer: Android
 * stops an app's timers in the background, but not its location updates.
 */
export class Sharing {
  readonly #ports: Ports;
  readonly #listeners = new Set<() => void>();
  readonly #sent = new Map<string, Sent>();
  /** An older answer of the server may still name them. */
  readonly #gone = new Set<string>();
  #isDeviceOn = false;
  state: SharingState = { sharing: [], sending: new Set() };

  constructor(ports: Ports) { this.#ports = ports; }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  #set(next: Partial<SharingState>): void {
    this.state = { ...this.state, ...next };
    for (const listener of this.#listeners) listener();
  }

  /** What the server knows, also from other devices. */
  know(known: Shared[]): void {
    const { sharing, sending } = this.state;
    const current = known.filter((one) => !this.#gone.has(one.sessionId));
    // One that was started here a moment ago may be missing in an older answer. If it has ended, the next position is refused.
    this.#set({ sharing: [...current, ...sharing.filter((one) => sending.has(one.sessionId) && !current.some((k) => k.sessionId === one.sessionId))] });
  }

  /** This phone sends its position from now on. */
  async begin(one: Shared, first?: Position): Promise<void> {
    // A second one in the same group ends the first.
    const others = this.state.sharing.filter((other) => other.groupId !== one.groupId && other.sessionId !== one.sessionId);
    const kept = new Set(others.map((other) => other.sessionId));
    this.#set({ sharing: [...others, one], sending: new Set([...[...this.state.sending].filter((id) => kept.has(id)), one.sessionId]), problem: undefined });
    if (first) this.take(first);
    if (this.#isDeviceOn) return;
    this.#isDeviceOn = true;
    try {
      await this.#ports.startDevice();
      if (!this.#isDeviceOn) await this.#ports.stopDevice(); // Stopped in the meantime.
    } catch {
      this.#isDeviceOn = false;
      if (this.state.sending.size) this.#set({ problem: "device" });
    }
  }

  /** Where this phone is now. */
  take(position: Position): void {
    this.sweep();
    if (!this.state.sending.size) return this.#rest();
    if (this.state.problem === "device") this.#set({ problem: undefined });
    for (const one of this.state.sharing) if (this.state.sending.has(one.sessionId)) void this.#send(one, position);
  }

  fail(): void { if (this.state.sending.size) this.#set({ problem: "device" }); }

  async #send(one: Shared, position: Position): Promise<void> {
    const now = Date.now();
    const last = this.#sent.get(one.sessionId) ?? { at: 0, sequence: 0, lead: 0, isWaiting: false };
    if (now - last.at < (last.isWaiting ? GIVE_UP_MS : SEND_EVERY_MS)) return;
    const mine: Sent = { at: now, sequence: Math.max(now + last.lead, last.sequence + 1), lead: last.lead, isWaiting: true };
    this.#sent.set(one.sessionId, mine);
    try {
      await this.#ports.publish(one, String(mine.sequence), position);
      if (this.state.problem === "refused") this.#set({ problem: undefined });
    } catch (error) {
      const reason = error instanceof ApiError ? error.reason : "";
      if (ENDED.has(reason)) this.#forget([one.sessionId]);
      // Another device whose clock is ahead has sent before.
      else if (reason === "STALE_SEQUENCE") mine.lead = mine.lead * 2 + 60_000;
      else if (reason === "INVALID_ARGUMENT" && this.state.sending.has(one.sessionId)) this.#set({ problem: "refused" });
      // Anything else: the next position is sent soon anyway.
    } finally {
      mine.isWaiting = false;
    }
  }

  async stop(sessionId: string): Promise<void> {
    const one = this.state.sharing.find((other) => other.sessionId === sessionId);
    if (!one) return;
    await this.#ports.stop(one);
    this.#forget([sessionId]);
  }

  /** Before signing out. False if a position may still be visible to others. */
  async stopAll(): Promise<boolean> {
    const results = await Promise.allSettled(this.state.sharing.map((one) => this.stop(one.sessionId)));
    return results.every((result) => result.status === "fulfilled");
  }

  /** The person has signed out, so this phone must not send for them any more. */
  clear(): void {
    this.#sent.clear();
    this.#gone.clear();
    this.#set({ sharing: [], sending: new Set(), problem: undefined });
    this.#rest();
  }

  /** Drops what has run out. */
  sweep(): void {
    const over = this.state.sharing.filter((one) => Date.parse(one.expireTime) <= Date.now()).map((one) => one.sessionId);
    if (over.length) this.#forget(over);
  }

  #forget(sessionIds: string[]): void {
    for (const id of sessionIds) {
      this.#gone.add(id);
      this.#sent.delete(id);
    }
    const sending = new Set([...this.state.sending].filter((id) => !sessionIds.includes(id)));
    this.#set({ sharing: this.state.sharing.filter((one) => !sessionIds.includes(one.sessionId)), sending, ...(!sending.size && { problem: undefined }) });
    if (!sending.size) this.#rest();
  }

  /** Also when nothing was started here: Android may have kept the updates from before the app was closed. */
  #rest(): void {
    this.#isDeviceOn = false;
    void this.#ports.stopDevice().catch(() => undefined);
  }
}
