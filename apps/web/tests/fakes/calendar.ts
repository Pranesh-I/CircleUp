import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import { invalid, Refusal } from "./refusal.ts";

type Schemas = components["schemas"];
type Event = Schemas["Event"];
type Stored = Omit<Event, "rsvpCounts" | "myRsvp">;
type Changes = Omit<Schemas["UpdateEventBody"], "reminders"> & { reminderMinutesBefore?: number[] };

const HOUR = 3_600_000;
const MAXIMUM_AHEAD = 5 * 366 * 86_400_000;
const notOpen = () => new Refusal(422, "EVENT_NOT_OPEN", "The event is cancelled or over");

/** The events of one group, with the rules of services/event-svc. */
export class FakeCalendar {
  readonly #groupId: string;
  readonly #events = new Map<string, Stored>();
  readonly #answers = new Map<string, Map<string, Schemas["Rsvp"]>>();
  readonly #journeys = new Map<string, Map<string, Schemas["Journey"]>>();
  /** What members were told or called for: "NOTIFY", "AUDIO" or "VIDEO". */
  readonly triggered: string[] = [];

  constructor(groupId: string) {
    this.#groupId = groupId;
  }

  create(creatorAccountId: string, body: Schemas["CreateEventBody"]): Stored {
    const event: Stored = {
      eventId: randomUUID(), groupId: this.#groupId, title: "", description: "", timeZone: "", status: "EVENT_STATUS_SCHEDULED",
      startAction: "START_ACTION_UNSPECIFIED", callKind: "CALL_KIND_UNSPECIFIED", reminderMinutesBefore: [], creatorAccountId, version: "1",
    };
    if (!body.startTime) throw invalid("start_time must be in the future, at most five years ahead");
    this.#apply(event, { title: "", timeZone: "", startAction: "START_ACTION_UNSPECIFIED", ...body });
    this.#events.set(event.eventId, event);
    this.#answers.set(event.eventId, new Map());
    return event;
  }

  /** The earliest first. */
  list(after: string | null, before: string | null): Stored[] {
    return [...this.#events.values()].filter((e) => (!after || Date.parse(e.startTime!) > Date.parse(after)) && (!before || Date.parse(e.startTime!) < Date.parse(before)))
      .sort((a, b) => Date.parse(a.startTime!) - Date.parse(b.startTime!));
  }

  find(eventId: string): Stored {
    const event = this.#events.get(eventId);
    if (!event) throw new Refusal(404, "NOT_FOUND", "There is no such event in this group");
    return event;
  }

  update(eventId: string, accountId: string, isOwner: boolean, { reminders, expectedVersion, ...body }: Schemas["UpdateEventBody"]): Stored {
    const event = this.#own(eventId, accountId, isOwner);
    this.#requireOpen(event);
    if (expectedVersion !== event.version) throw new Refusal(409, "STALE_VERSION", "The event has changed in the meantime");
    const wanted = structuredClone(event);
    this.#apply(wanted, { ...body, ...(reminders && { reminderMinutesBefore: reminders.minutesBefore ?? [] }) });
    const fixed = (e: Stored) => JSON.stringify([e.startTime, e.startAction, e.callKind, e.reminderMinutesBefore]);
    if (event.status === "EVENT_STATUS_STARTED" && fixed(wanted) !== fixed(event)) throw notOpen();
    if (wanted.startTime !== event.startTime) this.#journeys.delete(eventId);
    if (JSON.stringify(wanted) !== JSON.stringify(event)) wanted.version = String(Number(event.version) + 1);
    this.#events.set(eventId, wanted);
    return wanted;
  }

  cancel(eventId: string, accountId: string, isOwner: boolean): Stored {
    const event = this.#own(eventId, accountId, isOwner);
    if (event.status === "EVENT_STATUS_CANCELLED") return event;
    this.#requireOpen(event);
    event.status = "EVENT_STATUS_CANCELLED";
    event.version = String(Number(event.version) + 1);
    return event;
  }

  /** The kind of the call to start, or "". */
  trigger(eventId: string, accountId: string, isOwner: boolean, { action, callKind }: Schemas["CallOrNotifyBody"]): string {
    const isCall = action === "START_ACTION_CALL";
    if (!isCall && action !== "START_ACTION_NOTIFY") throw invalid("The action must be NOTIFY or CALL");
    if (!isCall && callKind) throw invalid("call_kind is only for the action CALL");
    const event = this.#own(eventId, accountId, isOwner);
    this.#requireOpen(event);
    if (event.status === "EVENT_STATUS_SCHEDULED") this.begin(eventId);
    this.triggered.push(isCall ? (callKind ?? "CALL_KIND_AUDIO").replace("CALL_KIND_", "") : "NOTIFY");
    return isCall ? (callKind ?? "CALL_KIND_AUDIO") : "";
  }

  begin(eventId: string): void {
    const event = this.find(eventId);
    event.status = "EVENT_STATUS_STARTED";
    event.version = String(Number(event.version) + 1);
  }

  answer(eventId: string, accountId: string, answer: Schemas["RsvpAnswer"] | undefined): Schemas["Rsvp"] {
    if (!answer || answer === "RSVP_ANSWER_UNSPECIFIED") throw invalid("answer must be YES, NO or MAYBE");
    this.#requireOpen(this.find(eventId));
    const answers = this.#answers.get(eventId)!;
    const kept = answers.get(accountId);
    const rsvp = kept?.answer === answer ? kept : { accountId, answer, answerTime: new Date().toISOString() };
    answers.set(accountId, rsvp);
    return rsvp;
  }

  go(eventId: string, accountId: string, step: Schemas["JourneyStep"] | undefined): void {
    if (!step || step === "JOURNEY_STEP_UNSPECIFIED") throw invalid("step must be NONE, ON_THE_WAY or ARRIVED");
    const event = this.find(eventId);
    this.#requireOpen(event);
    if (Date.now() < Date.parse(event.startTime!) - 12 * HOUR) throw new Refusal(422, "JOURNEY_TOO_EARLY", "It is too early to be on the way");
    if (Date.now() >= this.#closes(event)) throw notOpen();
    const journeys = this.#journeys.get(eventId) ?? new Map<string, Schemas["Journey"]>();
    this.#journeys.set(eventId, journeys);
    const old = journeys.get(accountId);
    if (step === "JOURNEY_STEP_NONE") return void journeys.delete(accountId);
    this.answer(eventId, accountId, "RSVP_ANSWER_YES");
    if (old?.step === step) return;
    const now = new Date().toISOString();
    journeys.set(accountId, step === "JOURNEY_STEP_ARRIVED" ? { ...old, accountId, step, arriveTime: now } : { accountId, step, leaveTime: old?.leaveTime ?? now });
  }

  day(eventId: string, members: Set<string>): Schemas["CircleDay"] {
    const event = this.find(eventId);
    const start = Date.parse(event.startTime!);
    const end = Date.parse(event.endTime ?? event.startTime!);
    // The days in the time zone of the event, as `expenses` in services/event-svc/src/event_svc/day.py.
    const midnight = (time: number) => Date.parse(`${new Intl.DateTimeFormat("en-CA", { timeZone: event.timeZone }).format(time)}T00:00:00Z`);
    const at = (time: number) => new Date(time).toISOString();
    const order = ({ arriveTime, leaveTime }: Schemas["Journey"]) => (arriveTime ? `a${arriveTime}` : `b${leaveTime}`);
    return {
      journeys: [...(this.#journeys.get(eventId)?.values() ?? [])].filter((one) => members.has(one.accountId)).sort((a, b) => (order(a) < order(b) ? -1 : 1)),
      journeyOpenTime: at(start - 12 * HOUR), journeyCloseTime: at(this.#closes(event)), photoStartTime: at(start - 3 * HOUR), photoEndTime: at(this.#closes(event) + 24 * HOUR),
      expenseStartTime: at(Math.min(midnight(start), start - 3 * HOUR)), expenseEndTime: at(Math.max(midnight(end) + 24 * HOUR, end + 3 * HOUR)),
    };
  }

  #closes(event: Stored): number {
    return event.endTime ? Date.parse(event.endTime) : Date.parse(event.startTime!) + 12 * HOUR;
  }

  /** Answers of people who have left are neither shown nor counted. */
  answers(eventId: string, members: Set<string>): Schemas["Rsvp"][] {
    this.find(eventId);
    return [...this.#answers.get(eventId)!.values()].filter((r) => members.has(r.accountId));
  }

  view(event: Stored, accountId: string, members: Set<string>): Event {
    const answers = this.answers(event.eventId, members);
    const count = (answer: string) => answers.filter((r) => r.answer === answer).length;
    return {
      ...event, status: event.status !== "EVENT_STATUS_CANCELLED" && this.#hasEnded(event) ? "EVENT_STATUS_ENDED" : event.status,
      rsvpCounts: { yes: count("RSVP_ANSWER_YES"), no: count("RSVP_ANSWER_NO"), maybe: count("RSVP_ANSWER_MAYBE") },
      myRsvp: answers.find((r) => r.accountId === accountId)?.answer ?? "RSVP_ANSWER_UNSPECIFIED",
    };
  }

  #own(eventId: string, accountId: string, isOwner: boolean): Stored {
    const event = this.find(eventId);
    if (!isOwner && event.creatorAccountId !== accountId) throw new Refusal(403, "PERMISSION_DENIED", "Only the event's creator or the group's owner may do this");
    return event;
  }

  #hasEnded(event: Stored): boolean {
    return event.endTime !== undefined && Date.parse(event.endTime) <= Date.now();
  }

  #requireOpen(event: Stored): void {
    if (event.status === "EVENT_STATUS_CANCELLED" || this.#hasEnded(event)) throw notOpen();
  }

  /** What is left out stays. */
  #apply(event: Stored, body: Changes): void {
    if (body.title !== undefined) {
      event.title = body.title.trim();
      if (!event.title || event.title.length > 200 || /\p{C}/u.test(event.title)) throw invalid("title must have 1 to 200 printable characters");
    }
    if (body.description !== undefined) event.description = body.description;
    if (event.description.length > 4000) throw invalid("description must have at most 4000 characters");
    if (body.place) {
      const { name = "", address = "", latitude, longitude } = body.place;
      if ((latitude === undefined) !== (longitude === undefined)) throw invalid("latitude and longitude belong together");
      if (name.length > 200 || address.length > 500) throw invalid("place is too long");
      if (name || address || latitude !== undefined) event.place = { name, address, ...(latitude !== undefined && { latitude, longitude }) };
      else delete event.place;
    }
    if (body.timeZone !== undefined) {
      if (!/^(UTC|[A-Z]\w+\/[\w/+-]+)$/.test(body.timeZone)) throw invalid("time_zone must be an IANA name such as Asia/Kolkata");
      event.timeZone = body.timeZone;
    }
    if (body.startAction !== undefined) {
      if (body.startAction === "START_ACTION_UNSPECIFIED") throw invalid("The action must be NOTIFY or CALL");
      event.startAction = body.startAction;
    }
    if (event.startAction === "START_ACTION_CALL") {
      event.callKind = body.callKind ?? (event.callKind === "CALL_KIND_UNSPECIFIED" ? "CALL_KIND_AUDIO" : event.callKind);
    } else {
      if (body.callKind) throw invalid("call_kind is only for the action CALL");
      event.callKind = "CALL_KIND_UNSPECIFIED";
    }
    if (body.reminderMinutesBefore) {
      event.reminderMinutesBefore = [...new Set(body.reminderMinutesBefore)].sort((a, b) => b - a);
      if (event.reminderMinutesBefore.length > 5 || event.reminderMinutesBefore.some((m) => m < 1 || m > 40_320)) throw invalid("At most 5 reminders");
    }
    if (body.startTime && Date.parse(body.startTime) !== Date.parse(event.startTime ?? "")) {
      const ahead = Date.parse(body.startTime) - Date.now();
      if (!(ahead > 0 && ahead <= MAXIMUM_AHEAD)) throw invalid("start_time must be in the future, at most five years ahead");
      event.startTime = body.startTime;
    }
    if (body.endTime) event.endTime = body.endTime;
    if (event.endTime && Date.parse(event.endTime) <= Date.parse(event.startTime!)) throw invalid("end_time must be after start_time");
  }

  /** For tests: let time pass, as far as this event is concerned. */
  shift(eventId: string, minutes: number): void {
    const event = this.find(eventId);
    const moved = (time: string) => new Date(Date.parse(time) - minutes * 60_000).toISOString();
    event.startTime = moved(event.startTime!);
    if (event.endTime) event.endTime = moved(event.endTime);
    if (event.status === "EVENT_STATUS_SCHEDULED" && Date.parse(event.startTime) <= Date.now()) this.begin(eventId);
  }

  /** For tests: the creator deleted their account. */
  forgetCreator(eventId: string): void {
    this.find(eventId).creatorAccountId = "";
  }
}
