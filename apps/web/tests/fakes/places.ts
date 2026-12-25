import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import { invalid, Refusal } from "./refusal.ts";

type Schemas = components["schemas"];
interface Sharing { value: Schemas["SharingSession"]; sequence: bigint; position?: Schemas["Position"] }

const MINUTES: Record<string, number> = { SHARING_DURATION_FIFTEEN_MINUTES: 15, SHARING_DURATION_ONE_HOUR: 60, SHARING_DURATION_FOUR_HOURS: 240 };
const DAY = 86_400_000;

/** Live positions and pins of one group, with the rules of services/location-svc. */
export class FakePlaces {
  readonly #groupId: string;
  readonly sharing = new Map<string, Sharing>();
  pins: Schemas["Pin"][] = [];

  constructor(groupId: string) {
    this.#groupId = groupId;
  }

  start(accountId: string, { duration, consent }: Schemas["StartSharingBody"]): Schemas["SharingSession"] {
    const minutes = MINUTES[duration ?? ""];
    if (!minutes) throw invalid("duration must be 15 minutes, 1 hour or 4 hours");
    if (!consent) throw new Refusal(422, "CONSENT_REQUIRED", "Agree to share your location first");
    for (const { value } of this.active()) if (value.accountId === accountId) value.status = "SHARING_STATUS_STOPPED";
    const value: Schemas["SharingSession"] = {
      sessionId: randomUUID(), groupId: this.#groupId, accountId, status: "SHARING_STATUS_ACTIVE",
      startTime: new Date().toISOString(), expireTime: new Date(Date.now() + minutes * 60_000).toISOString(),
    };
    this.sharing.set(value.sessionId, { value, sequence: 0n });
    return value;
  }

  active(): Sharing[] {
    for (const { value } of this.sharing.values()) {
      if (value.status === "SHARING_STATUS_ACTIVE" && Date.parse(value.expireTime!) <= Date.now()) value.status = "SHARING_STATUS_EXPIRED";
    }
    return [...this.sharing.values()].filter(({ value }) => value.status === "SHARING_STATUS_ACTIVE");
  }

  stop(sessionId: string, accountId: string): Schemas["SharingSession"] {
    const { value } = this.#own(sessionId, accountId);
    if (value.status === "SHARING_STATUS_ACTIVE") value.status = "SHARING_STATUS_STOPPED";
    return value;
  }

  /** The member has left, or the group no longer allows it. */
  revoke(accountId?: string): void {
    for (const { value } of this.active()) if (!accountId || value.accountId === accountId) value.status = "SHARING_STATUS_REVOKED";
  }

  publish(sessionId: string, accountId: string, { sequence, position }: Schemas["PublishPositionBody"]): string {
    const sharing = this.#own(sessionId, accountId);
    if (!this.active().includes(sharing)) throw new Refusal(422, "SHARING_ENDED", "Sharing has ended");
    if (!sequence || BigInt(sequence) <= 0n) throw invalid("sequence must be positive");
    const place = this.#place(position);
    if (Date.parse(place.captureTime!) < Date.parse(sharing.value.startTime!) - 60_000) throw invalid("capture_time is before this session, which the consent does not cover");
    if (BigInt(sequence) <= sharing.sequence) throw new Refusal(409, "STALE_SEQUENCE", "A newer position was already accepted");
    sharing.sequence = BigInt(sequence);
    sharing.position = place;
    return sequence;
  }

  live(): Schemas["LiveLocation"][] {
    return this.active().filter((s) => s.position).map(({ value, position }) => ({ accountId: value.accountId, sessionId: value.sessionId, position, expireTime: value.expireTime }));
  }

  addPin(accountId: string, { position, label = "" }: Schemas["CreatePinBody"]): Schemas["Pin"] {
    if (label.trim().length > 100 || /\p{Cc}/u.test(label)) throw invalid("label must be one line of at most 100 characters");
    const place = this.#place(position);
    if (this.current().filter((p) => p.accountId === accountId).length >= 20) throw new Refusal(429, "RESOURCE_EXHAUSTED", "At most 20 pins at a time; delete one first");
    const pin = { pinId: randomUUID(), groupId: this.#groupId, accountId, position: place, label: label.trim(), expireTime: new Date(Date.now() + DAY).toISOString() };
    this.pins.push(pin);
    return pin;
  }

  current(): Schemas["Pin"][] {
    return this.pins.filter((p) => Date.parse(p.expireTime!) > Date.now());
  }

  deletePin(pinId: string, accountId: string): void {
    if (!this.pins.some((p) => p.pinId === pinId && p.accountId === accountId)) throw new Refusal(404, "NOT_FOUND", "You have no such pin");
    this.pins = this.pins.filter((p) => p.pinId !== pinId);
  }

  #own(sessionId: string, accountId: string): Sharing {
    const sharing = this.sharing.get(sessionId);
    if (sharing?.value.accountId !== accountId) throw new Refusal(404, "NOT_FOUND", "No such sharing session");
    return sharing;
  }

  #place(position: Schemas["Position"] | undefined): Schemas["Position"] {
    const { latitude = 0, longitude = 0, accuracyMeters = 0, captureTime } = position ?? {};
    if (!captureTime) throw invalid("position needs a capture_time");
    if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && accuracyMeters >= 0)) throw invalid("position is out of range");
    if (Date.parse(captureTime) > Date.now() + 60_000) throw invalid("capture_time is in the future");
    return { latitude, longitude, accuracyMeters, captureTime };
  }
}
