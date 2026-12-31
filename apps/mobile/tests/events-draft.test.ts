import { describe, expect, it } from "vitest";
import { type Draft, readDraft, reminderChoices, startChoices, startDraft } from "@/events/draft";
import type { Schemas } from "@/lib/api/client";

const NOW = Date.parse("2026-12-26T10:00:00Z");
const event = (part: Partial<Schemas["Event"]> = {}): Schemas["Event"] => ({
  eventId: "e", groupId: "g", title: "Hike", description: "Bring water", place: { name: "Station", address: "Main road", latitude: 1, longitude: 2 },
  startTime: "2026-12-31T13:00:25Z", endTime: "2026-12-31T15:00:25Z", timeZone: "Asia/Kolkata", status: "EVENT_STATUS_SCHEDULED", startAction: "START_ACTION_NOTIFY",
  reminderMinutesBefore: [60, 1440], creatorAccountId: "a", myRsvp: "RSVP_ANSWER_UNSPECIFIED", version: "4", callKind: "CALL_KIND_UNSPECIFIED", ...part,
});
const planned = (part: Partial<Draft>): Draft => ({ ...startDraft(undefined, "Asia/Kolkata"), title: "Hike", start: { day: "2026-12-31", time: "18:30" }, ...part });
const changed = (part: Partial<Draft>, one = event()) => readDraft({ ...startDraft(one), ...part }, one, NOW);

describe("planning an event", () => {
  it("sends the moment, the zone and a reminder, and nothing that was left empty", () => expect(readDraft(planned({ title: " Hike " }), undefined, NOW)).toEqual({ create: {
    title: "Hike", description: "", startTime: "2026-12-31T13:00:00.000Z", timeZone: "Asia/Kolkata", reminderMinutesBefore: [60], startAction: "START_ACTION_NOTIFY",
  } }));

  it("sends everything that was entered", () => expect(readDraft(planned({
    end: { day: "2027-01-01", time: "01:00" }, placeName: "Station ", placeAddress: "", action: "VIDEO", reminders: [10, 1440], description: "Bring water",
  }), undefined, NOW)).toMatchObject({ create: {
    endTime: "2026-12-31T19:30:00.000Z", place: { name: "Station", address: "" }, startAction: "START_ACTION_CALL", callKind: "CALL_KIND_VIDEO", reminderMinutesBefore: [1440, 10],
  } }));

  it("sends a meeting point also without a name", () => expect(readDraft(planned({ spot: { latitude: 0, longitude: 4 } }), undefined, NOW)).toMatchObject({ create: { place: { latitude: 0, longitude: 4 } } }));

  it.each<[string, Partial<Draft>, object]>([
    ["nothing", { title: " ", start: { day: "", time: "" } }, { title: "Enter a title.", start: "Choose the date and the time." }],
    ["a day without a time", { start: { day: "2026-12-31", time: "" } }, { start: "Choose the date and the time." }],
    ["half an end", { end: { day: "", time: "18:00" } }, { end: "Choose the date and the time." }],
    ["the past", { start: { day: "2026-12-26", time: "15:30" } }, { start: "Choose a time in the future." }],
    ["far away", { start: { day: "2032-01-31", time: "18:30" } }, { start: "Choose a time in the next five years." }],
    ["an end before the start", { end: { day: "2026-12-31", time: "18:30" } }, { end: "The end must be after the start." }],
    ["an end years later", { end: { day: "2033-01-01", time: "18:30" } }, { end: "The end can be at most five years after the start." }],
    ["a skipped time", { zone: "Europe/Berlin", start: { day: "2027-03-28", time: "02:30" } }, { start: "The clocks skip this time on that day. Choose another." }],
    ["too many reminders", { reminders: [1, 2, 3, 4, 5, 6] }, { reminders: "Choose at most 5." }],
    ["an unknown zone", { zone: "Mars/Olympus" }, { zone: "This phone does not know this time zone. Choose another." }],
  ])("refuses %s", (_, part, problems) => expect(readDraft(planned(part), undefined, NOW)).toEqual({ problems }));
});

describe("changing an event", () => {
  it("sends nothing if nothing was touched, also with seconds that the form does not show", () => expect(changed({})).toEqual({ change: {} }));

  it.each<[string, Partial<Draft>, object]>([
    ["title", { title: "Long hike" }, { title: "Long hike" }],
    ["description, also when it is removed", { description: "" }, { description: "" }],
    ["meeting point", { spot: { latitude: 3, longitude: 4 } }, { place: { name: "Station", address: "Main road", latitude: 3, longitude: 4 } }],
    ["place and meeting point", { placeName: "Lake", spot: { latitude: 3, longitude: 4 } }, { place: { name: "Lake", address: "Main road", latitude: 3, longitude: 4 } }],
    ["meeting point, taken away", { spot: undefined }, { place: { name: "Station", address: "Main road" } }],
    ["place, without its old position", { placeName: "Lake" }, { place: { name: "Lake", address: "Main road" } }],
    ["start only", { start: { day: "2026-12-31", time: "18:00" } }, { startTime: "2026-12-31T12:30:00.000Z" }],
    ["call", { action: "AUDIO" }, { startAction: "START_ACTION_CALL", callKind: "CALL_KIND_AUDIO" }],
    ["reminders, also when all are removed", { reminders: [] }, { reminders: { minutesBefore: [] } }],
    ["order of reminders, which means nothing", { reminders: [1440, 60] }, {}],
  ])("sends only the %s", (_, part, change) => expect(changed(part)).toEqual({ change }));

  it("moves both times with the zone, because the clocks stay the same", () => expect(changed({ zone: "UTC" })).toEqual({
    change: { timeZone: "UTC", startTime: "2026-12-31T18:30:00.000Z", endTime: "2026-12-31T20:30:00.000Z" },
  }));

  it("explains that an end cannot be removed", () => expect(changed({ end: { day: "", time: "" } })).toEqual({ problems: { end: "The end can be changed, but not removed." } }));

  it("leaves the start, the start action and the reminders alone once it has started", () => {
    const one = event({ status: "EVENT_STATUS_STARTED", startTime: "2026-12-26T09:00:00Z", endTime: undefined });
    expect(changed({}, one)).toEqual({ change: {} });
    expect(changed({ end: { day: "2026-12-26", time: "17:00" }, action: "AUDIO", reminders: [] }, one)).toEqual({ change: { endTime: "2026-12-26T11:30:00.000Z" } });
    expect(changed({ zone: "UTC" }, one)).toEqual({ change: { timeZone: "UTC" } });
  });

  it("does not send an old name of a zone as a change", () => expect(changed({}, event({ timeZone: "Asia/Calcutta" }))).toEqual({ change: {} }));
});

it("offers calls only where they are set up, and keeps one that another app planned", () => {
  const values = (hasCalls: boolean, one?: Schemas["Event"]) => startChoices(hasCalls, one).map(([value]) => value);
  expect(values(true)).toEqual(["NOTIFY", "AUDIO", "VIDEO"]);
  expect(values(false)).toEqual(["NOTIFY"]);
  expect(values(false, event({ startAction: "START_ACTION_CALL", callKind: "CALL_KIND_VIDEO" }))).toEqual(["NOTIFY", "VIDEO"]);
  expect(reminderChoices(event({ reminderMinutesBefore: [30, 60] }))).toEqual([10, 30, 60, 1440, 10_080]);
});
