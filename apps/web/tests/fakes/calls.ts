import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import type { FakeLiveKit } from "./livekit.ts";
import { invalid, Refusal } from "./refusal.ts";

type Schemas = components["schemas"];
type Call = Schemas["Call"];
type Status = "RINGING" | "JOINED" | "DECLINED" | "LEFT" | "REMOVED";
interface Seat { accountId: string; identity: string }

const HOUR = 3_600_000;
const ended = () => new Refusal(422, "CALL_ENDED", "The call has ended");

/** The calls of one group, with the rules of services/call-svc. Ringing does not stop by itself. */
export class FakeCalls {
  readonly #groupId: string;
  readonly #livekit?: FakeLiveKit;
  readonly calls: Call[] = [];
  readonly #seats = new Map<string, Seat[]>();
  maximum = 8;

  constructor(groupId: string, livekit?: FakeLiveKit) {
    this.#groupId = groupId;
    this.#livekit = livekit;
  }

  /** Ring the group, or return the open call. */
  start(accountId: string, kind: string | undefined, members: Iterable<string>, eventId = ""): Call {
    if (kind !== "CALL_KIND_AUDIO" && kind !== "CALL_KIND_VIDEO") throw invalid("kind must be audio or video");
    if (!this.#livekit) throw new Refusal(503, "UNAVAILABLE", "Calls are not available");
    let call = this.calls.find((c) => c.status !== "CALL_STATUS_ENDED");
    if (call && !eventId) return call;
    if (!call) {
      call = {
        callId: randomUUID(), groupId: this.#groupId, initiatorAccountId: accountId, kind, status: "CALL_STATUS_RINGING", participants: [],
        maximumParticipants: this.maximum, startTime: new Date().toISOString(), endDeadline: new Date(Date.now() + HOUR).toISOString(), eventId,
      };
      this.calls.unshift(call);
      this.#seats.set(call.callId, []);
    }
    for (const member of members) if ((eventId || member !== accountId) && this.#person(call, member)?.status !== "PARTICIPANT_STATUS_JOINED") this.#set(call, member, "RINGING");
    return call;
  }

  find(callId: string): Call {
    const call = this.calls.find((c) => c.callId === callId);
    if (!call) throw new Refusal(404, "NOT_FOUND", "No such call");
    return call;
  }

  join(callId: string, accountId: string): Schemas["JoinCallResponse"] {
    const call = this.find(callId);
    if (call.status === "CALL_STATUS_ENDED") throw ended();
    const seats = this.#seats.get(callId)!;
    let seat = seats.find((s) => s.accountId === accountId);
    if (!seat) {
      if (seats.length >= this.maximum) throw new Refusal(429, "CALL_FULL", "The call is full");
      seat = { accountId, identity: `${accountId}_${randomUUID()}` };
      seats.push(seat);
      const isMuted = !!call.eventId;
      Object.assign(this.#set(call, accountId, "JOINED"), { joinTime: new Date().toISOString(), audioMuted: isMuted, videoMuted: isMuted || call.kind === "CALL_KIND_AUDIO" });
      call.participants.sort((a, b) => (a.joinTime ?? "~").localeCompare(b.joinTime ?? "~"));
      if (call.eventId || accountId !== call.initiatorAccountId) call.status = "CALL_STATUS_ACTIVE";
    }
    const { accessToken, expireTime } = this.#livekit!.admit(callId, seat.identity, call.kind === "CALL_KIND_VIDEO");
    return { call, serverUrl: this.#livekit!.origin, accessToken, tokenExpireTime: expireTime, joinWithMediaOff: !!call.eventId };
  }

  decline(callId: string, accountId: string): void {
    const call = this.find(callId);
    const person = this.#person(call, accountId);
    if (!person) throw new Refusal(404, "NOT_FOUND", "No such call");
    if (call.status === "CALL_STATUS_ENDED" || person.status !== "PARTICIPANT_STATUS_RINGING") return;
    person.status = "PARTICIPANT_STATUS_DECLINED";
    if (call.status === "CALL_STATUS_RINGING" && !call.eventId && !call.participants.some((p) => p.status === "PARTICIPANT_STATUS_RINGING")) this.#end(call);
  }

  leave(callId: string, accountId: string): void {
    const call = this.find(callId);
    if (accountId !== call.initiatorAccountId && !this.#person(call, accountId)) throw new Refusal(404, "NOT_FOUND", "No such call");
    if (call.status === "CALL_STATUS_ENDED") return;
    const hadSeats = this.#seats.get(callId)!.length > 0;
    this.#unseat(call, accountId, "LEFT");
    if (!hadSeats && accountId === call.initiatorAccountId && !call.eventId) this.#end(call);
  }

  /** The person who started the call, or the owner. */
  end(callId: string, accountId: string, isOwner: boolean): Call {
    const call = this.find(callId);
    if (!isOwner && call.initiatorAccountId !== accountId) throw new Refusal(403, "PERMISSION_DENIED", "Only the person who started the call or the group owner can end it");
    if (call.status !== "CALL_STATUS_ENDED") this.#end(call);
    return call;
  }

  setMedia(callId: string, accountId: string, { audioMuted = false, videoMuted = false }: Schemas["SetMediaStateBody"]): Schemas["Participant"] {
    const call = this.find(callId);
    if (call.status === "CALL_STATUS_ENDED") throw ended();
    if (call.kind === "CALL_KIND_AUDIO" && !videoMuted) throw invalid("This is an audio call");
    if (!this.#seats.get(callId)!.some((s) => s.accountId === accountId)) throw new Refusal(422, "FAILED_PRECONDITION", "Join the call first");
    return Object.assign(this.#person(call, accountId)!, { audioMuted, videoMuted });
  }

  /** The person left the group, or without an account: the group may not have calls any more. */
  revoke(accountId?: string): void {
    for (const call of this.calls.filter((c) => c.status !== "CALL_STATUS_ENDED")) {
      if (accountId) this.#unseat(call, accountId, "REMOVED");
      else this.#end(call);
    }
  }

  identityOf(callId: string, accountId: string): string | undefined {
    return this.#seats.get(callId)!.find((s) => s.accountId === accountId)?.identity;
  }

  #person(call: Call, accountId: string) {
    return call.participants.find((p) => p.accountId === accountId);
  }

  #set(call: Call, accountId: string, status: Status): Schemas["Participant"] {
    let person = this.#person(call, accountId);
    if (!person) call.participants.push((person = { accountId, status: "PARTICIPANT_STATUS_RINGING", audioMuted: false, videoMuted: false }));
    person.status = `PARTICIPANT_STATUS_${status}`;
    return person;
  }

  #unseat(call: Call, accountId: string, status: Status): void {
    const seats = this.#seats.get(call.callId)!;
    const seat = seats.find((s) => s.accountId === accountId);
    if (!seat) return;
    this.#seats.set(call.callId, seats.filter((s) => s !== seat));
    this.#set(call, accountId, status);
    this.#livekit?.remove(call.callId, seat.identity);
    if (seats.length === 1) this.#end(call);
  }

  #end(call: Call): void {
    for (const seat of this.#seats.get(call.callId)!) this.#set(call, seat.accountId, "LEFT");
    this.#seats.set(call.callId, []);
    call.status = "CALL_STATUS_ENDED";
    call.endTime = new Date().toISOString();
    this.#livekit?.close(call.callId);
  }
}
