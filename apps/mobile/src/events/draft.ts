import type { Schemas } from "@/lib/api/client";
import { currentName, knownZone, MAXIMUM_AHEAD, MAXIMUM_REMINDERS, toInstant, toWallTime } from "@/lib/event-time";
import { type Exact, spotOf } from "./circle-day";
import { phoneZone } from "./time";

export const STARTS = [["NOTIFY", "Notify everybody"], ["AUDIO", "Start an audio call"], ["VIDEO", "Start a video call"]] as const;
export type Start = (typeof STARTS)[number][0];
const REMINDERS = [10, 60, 1440, 10_080];

/** A day (`2026-12-31`) and a time (`18:30`) as clocks where the event is show them, or "". */
export interface Wall { day: string; time: string }
export interface Draft {
  title: string; description: string; start: Wall; end: Wall; zone: string; placeName: string; placeAddress: string; /** The meeting point on the map. */ spot?: Exact; action: Start; reminders: number[];
}
export interface Problems { title?: string; start?: string; end?: string; zone?: string; reminders?: string }

const EMPTY: Wall = { day: "", time: "" };
const descending = (minutes: number[]) => [...minutes].sort((a, b) => b - a);
const actionOf = (start: Start): Pick<Schemas["CreateEventBody"], "startAction" | "callKind"> => (
  start === "NOTIFY" ? { startAction: "START_ACTION_NOTIFY" } : { startAction: "START_ACTION_CALL", callKind: `CALL_KIND_${start}` });

function wallOf(instant: string | undefined, zone: string): Wall {
  if (!instant) return EMPTY;
  const [day, time] = toWallTime(instant, zone).split("T") as [string, string];
  return { day, time };
}

export function startOf(event: Schemas["Event"] | undefined): Start {
  if (event?.startAction !== "START_ACTION_CALL") return "NOTIFY";
  return event.callKind === "CALL_KIND_VIDEO" ? "VIDEO" : "AUDIO";
}

/** Empty, or filled with the event to change. A zone that this phone does not know is replaced, and its times are in UTC. */
export function startDraft(event?: Schemas["Event"], mine = phoneZone()): Draft {
  if (!event) return { title: "", description: "", start: EMPTY, end: EMPTY, zone: mine, placeName: "", placeAddress: "", action: "NOTIFY", reminders: [60] };
  const zone = knownZone(event.timeZone);
  return {
    title: event.title, description: event.description, start: wallOf(event.startTime, zone), end: wallOf(event.endTime, zone), zone: currentName(zone),
    placeName: event.place?.name ?? "", placeAddress: event.place?.address ?? "", spot: spotOf(event.place), action: startOf(event), reminders: event.reminderMinutesBefore,
  };
}

/** The usual reminders, and those that another app has set. */
export const reminderChoices = (event?: Schemas["Event"]) => [...new Set([...REMINDERS, ...(event?.reminderMinutesBefore ?? [])])].sort((a, b) => a - b);

/** Where calls are not set up, one that another app has planned stays, until somebody chooses differently. */
export const startChoices = (hasCalls: boolean, event?: Schemas["Event"]) => STARTS.filter(([value]) => hasCalls || value === "NOTIFY" || value === startOf(event));

/** Its start, start action and reminders are then fixed. The rest is not. */
export const hasStarted = (event?: Schemas["Event"]) => event?.status === "EVENT_STATUS_STARTED";

/** What to send, or what is wrong. A change has only what is different, because Event keeps what is left out. */
export function readDraft(draft: Draft, event?: Schemas["Event"], now = Date.now()): { problems: Problems } | { create: Schemas["CreateEventBody"] } | { change: Schemas["UpdateEventBody"] } {
  const { zone, reminders } = draft;
  if (knownZone(zone) !== zone) return { problems: { zone: "This phone does not know this time zone. Choose another." } };
  const isFixed = hasStarted(event);
  const before = event && startDraft(event);
  // Compared with the event itself, so that a zone this phone had to replace counts as a change.
  const isMoved = !event || zone !== currentName(event.timeZone);
  const [title, description, name, address] = [draft.title, draft.description, draft.placeName, draft.placeAddress].map((text) => text.trim()) as [string, string, string, string];
  const problems: Problems = {};
  if (!title) problems.title = "Enter a title.";

  function read(which: "start" | "end"): string | undefined {
    const { day, time } = draft[which];
    // An unchanged time keeps its exact moment.
    if (!isMoved && day === before?.[which].day && time === before[which].time) return which === "start" ? event?.startTime : event?.endTime;
    if (!day && !time) return undefined;
    const instant = day && time ? toInstant(`${day}T${time}`, zone) : undefined;
    if (!instant) problems[which] = day && time ? "The clocks skip this time on that day. Choose another." : "Choose the date and the time.";
    return instant;
  }
  const startTime = isFixed ? event?.startTime : read("start");
  const endTime = read("end");
  const start = Date.parse(startTime ?? "");
  if (!isFixed) {
    if (!startTime) problems.start ??= "Choose the date and the time.";
    else if (startTime !== event?.startTime && start <= now) problems.start = "Choose a time in the future.";
    else if (start > now + MAXIMUM_AHEAD) problems.start = "Choose a time in the next five years.";
    if (reminders.length > MAXIMUM_REMINDERS) problems.reminders = `Choose at most ${MAXIMUM_REMINDERS}.`;
  }
  if (!endTime && event?.endTime) problems.end ??= "The end can be changed, but not removed.";
  else if (startTime && endTime && Date.parse(endTime) <= start) problems.end = "The end must be after the start.";
  else if (endTime && Date.parse(endTime) > start + MAXIMUM_AHEAD) problems.end = "The end can be at most five years after the start.";
  if (Object.keys(problems).length) return { problems };

  // A meeting point that nobody chose anew belongs to the old place.
  const isSpotNew = draft.spot?.latitude !== before?.spot?.latitude || draft.spot?.longitude !== before?.spot?.longitude;
  const place = { name, address, ...(isSpotNew && draft.spot) };
  if (!event) {
    return { create: {
      title, description, startTime, timeZone: zone, reminderMinutesBefore: descending(reminders), ...actionOf(draft.action),
      ...(endTime && { endTime }), ...((name || address || draft.spot) && { place }),
    } };
  }
  return { change: {
    ...(title !== event.title && { title }),
    ...(description !== event.description.trim() && { description }),
    ...((isSpotNew || name !== (event.place?.name ?? "").trim() || address !== (event.place?.address ?? "").trim()) && { place }),
    ...(endTime !== event.endTime && { endTime }),
    ...(isMoved && { timeZone: zone }),
    ...(!isFixed && {
      ...(startTime !== event.startTime && { startTime }),
      ...(draft.action !== startOf(event) && actionOf(draft.action)),
      ...(descending(reminders).join() !== descending(event.reminderMinutesBefore).join() && { reminders: { minutesBefore: descending(reminders) } }),
    }),
  } };
}
