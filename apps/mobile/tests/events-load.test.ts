import { beforeEach, describe, expect, it, vi } from "vitest";
import { groupAnswers, loadDay, loadEvent, loadEvents, loadEventWithAnswers } from "@/events/load";
import { directions, eventLabel } from "@/events/status";
import { describeTime, describeTimes } from "@/events/time";
import { ZONES } from "@/events/zones";
import { createApiClient, type Schemas } from "@/lib/api/client";
import { currentName } from "@/lib/event-time";

type Answer = object | [status: number, reason: string];
let answers: Record<string, Answer>;
let asked: URL[];
const api = createApiClient({
  baseUrl: "https://api.test",
  fetch: async (request) => {
    const url = new URL(request.url);
    asked.push(url);
    const answer = answers[url.pathname] ?? [404, "NOT_FOUND"];
    return Array.isArray(answer) ? Response.json({ error: { reason: answer[1], message: "No" } }, { status: answer[0] }) : Response.json(answer);
  },
});
const event = { eventId: "e", groupId: "g", title: "Hike", status: "EVENT_STATUS_SCHEDULED", creatorAccountId: "a", version: "1" };
const day = {
  journeys: [{ accountId: "r", step: "JOURNEY_STEP_ARRIVED" }], journeyOpenTime: "2026-12-31T01:00:00Z", journeyCloseTime: "2026-12-31T18:00:00Z",
  photoStartTime: "2026-12-31T10:00:00Z", photoEndTime: "2027-01-01T15:00:00Z", expenseStartTime: "2026-12-31T00:00:00Z", expenseEndTime: "2027-01-01T00:00:00Z",
};
const group = (part: object = {}) => ({ group: { groupId: "g", status: "GROUP_STATUS_ACTIVE", ownerAccountId: "o", ...part } });

beforeEach(() => {
  asked = [];
  answers = {
    "/v1/me": { account: { accountId: "a", displayName: "Asha", contacts: [] } },
    "/v1/groups/g": group(),
    "/v1/groups/g/events": { events: [event], nextPageToken: "" },
    "/v1/groups/g/events/e": { event },
    "/v1/groups/g/events/e/rsvps": { rsvps: [{ accountId: "r", answer: "RSVP_ANSWER_YES" }], nextPageToken: "" },
    "/v1/groups/g/events/e/day": { day },
    "/v1/groups/g/photos": { photos: [{ photoId: "p", uploaderAccountId: "r", caption: "" }], nextPageToken: "" },
    "/v1/groups/g/expenses": { expenses: [{ expenseId: "x", status: "EXPENSE_STATUS_ACTIVE" }, { expenseId: "y", status: "EXPENSE_STATUS_DELETED" }], nextPageToken: "" },
    "/v1/groups/g/debts": { debts: [], currencyCode: "INR" },
    "/v1/groups/g/members": { members: [{ accountId: "a" }, { accountId: "r" }], nextPageToken: "" },
    "/v1/profiles": { profiles: [{ accountId: "r", displayName: "Ravi" }] },
  };
});

describe("the list of events", () => {
  const query = () => Object.fromEntries(asked.find((url) => url.pathname.endsWith("/events"))!.searchParams);

  it("begins a day ago, so that an event that is going on is there", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-26T10:00:00Z"), toFake: ["Date"] });
    expect(await loadEvents(api, "g", undefined, 1)).toMatchObject({ isActive: true, list: { items: [{ eventId: "e" }], next: "" } });
    vi.useRealTimers();
    expect(query()).toEqual({ startAfter: "2026-12-25T10:00:00.000Z", pageSize: "20" });
  });

  it("shows one month", async () => {
    await loadEvents(api, "g", "2026-12", 1);
    expect(query()).toEqual({ startAfter: "2026-11-30T23:59:59.999Z", startBefore: "2027-01-01T00:00:00.000Z", pageSize: "20" });
  });

  it("explains why it is closed, and hides no other failure", async () => {
    answers["/v1/groups/g/events"] = [403, "FEATURE_DISABLED"];
    expect((await loadEvents(api, "g", undefined, 1)).list).toBe("FEATURE_DISABLED");
    answers["/v1/groups/g/events"] = [403, "NOT_A_MEMBER"];
    await expect(loadEvents(api, "g", undefined, 1)).rejects.toMatchObject({ reason: "NOT_A_MEMBER" });
  });
});

describe("what one may do with an event", () => {
  it.each<[string, object, object, object]>([
    ["the person who planned it", {}, {}, { canAnswer: true, canChange: true, canCancel: true }],
    ["the group's owner", { creatorAccountId: "r" }, { ownerAccountId: "a" }, { canAnswer: true, canChange: true, canCancel: true }],
    ["another member", { creatorAccountId: "r" }, {}, { canAnswer: true, canChange: false, canCancel: false }],
    ["anybody, once it is cancelled", { status: "EVENT_STATUS_CANCELLED" }, {}, { canAnswer: false, canChange: false, canCancel: false }],
    ["the planner in a group with too few members", {}, { status: "GROUP_STATUS_RESTRICTED" }, { canAnswer: false, canChange: false, canCancel: true }],
  ])("%s", async (_, eventPart, groupPart, allowed) => {
    answers["/v1/groups/g/events/e"] = { event: { ...event, ...eventPart } };
    answers["/v1/groups/g"] = group(groupPart);
    expect(await loadEvent(api, "g", "e")).toMatchObject(allowed);
  });
});

it("shows who answered what, and who has not", async () => {
  expect(await loadEventWithAnswers(api, "g", "e")).toMatchObject({ names: { r: "Ravi" }, answers: [{ text: "Yes", people: ["r"] }, { text: "No answer yet", people: ["a"] }] });
  expect(groupAnswers([{ accountId: "a", answer: "RSVP_ANSWER_UNSPECIFIED" }], [{ accountId: "a" }])).toEqual([{ text: "No answer yet", people: ["a"] }]);
});

describe("the day of an event", () => {
  const at = async (now: string, status: Schemas["EventStatus"] = "EVENT_STATUS_SCHEDULED") => {
    vi.useFakeTimers({ now: new Date(now), toFake: ["Date"] });
    try { return await loadDay(api, "g", { eventId: "e", status }); } finally { vi.useRealTimers(); }
  };
  const query = (path: string) => Object.fromEntries(asked.find((url) => url.pathname.endsWith(path))?.searchParams ?? []);

  it("asks for nothing that cannot be there yet", async () => {
    expect(await at("2026-12-30T10:00:00Z")).toMatchObject({ phase: "before", photos: undefined, book: undefined });
    expect(asked).toHaveLength(1);
  });

  it("collects the photos and expenses of that time", async () => {
    expect(await at("2026-12-31T14:00:00Z")).toMatchObject({ phase: "open", photos: [{ photoId: "p" }], book: { expenses: [{ expenseId: "x" }], currencyCode: "INR" } });
    expect(query("/photos")).toMatchObject({ createAfter: day.photoStartTime, createBefore: day.photoEndTime });
    expect(query("/expenses")).toMatchObject({ expenseAfter: day.expenseStartTime, expenseBefore: day.expenseEndTime });
  });

  it("goes on without what the group has switched off, and hides no other failure", async () => {
    answers["/v1/groups/g/photos"] = [403, "FEATURE_DISABLED"];
    expect(await at("2026-12-31T20:00:00Z")).toMatchObject({ phase: "over", photos: undefined, book: { currencyCode: "INR" } });
    answers["/v1/groups/g/photos"] = [500, "INTERNAL"];
    await expect(at("2026-12-31T20:00:00Z")).rejects.toMatchObject({ status: 500 });
  });

  it("has nothing for a cancelled event", async () => {
    expect((await at("2026-12-31T14:00:00Z", "EVENT_STATUS_CANCELLED")).phase).toBeUndefined();
    expect(asked).toHaveLength(1);
  });
});

it("leads any map app to the meeting point, or else to the address", () => {
  expect(directions({ name: "Café (old)", address: "", latitude: 1, longitude: 2 })).toBe("geo:0,0?q=1,2(Caf%C3%A9%20old)");
  expect(directions({ name: "Lake", address: "Main road" })).toBe("geo:0,0?q=Lake%2C%20Main%20road");
});

describe("times", () => {
  const [start, end] = ["2026-12-31T13:00:00Z", "2026-12-31T15:00:00Z"];

  it("shows the end without its day if it is the same", () => {
    expect(describeTime(start, end, "Asia/Kolkata")).toMatch(/31 Dec 2026.*18:30 – 20:30$/);
    expect(describeTime(start, end, "Asia/Tokyo")).toMatch(/31 Dec 2026.*22:00 – .*1 Jan 2027.*00:00$/);
    expect(describeTime(start, undefined, "UTC")).toMatch(/13:00$/);
    expect(describeTime(undefined, end, "UTC")).toBe("Unknown time");
  });

  it("does not need formatRange, which the phone may not have", () => {
    const missing = vi.spyOn(Intl.DateTimeFormat.prototype, "formatRange").mockImplementation(() => { throw new TypeError("undefined is not a function"); });
    expect(describeTime(start, end, "UTC")).toMatch(/13:00 – 15:00$/);
    missing.mockRestore();
  });

  it("adds the phone's own time only if it differs", () => {
    const one = { startTime: start, timeZone: "Asia/Calcutta" };
    expect(describeTimes(one, "Asia/Kolkata")).toMatch(/18:30 \(Asia\/Kolkata\)$/);
    expect(describeTimes(one, "UTC")).toMatch(/18:30 \(Asia\/Kolkata\)\nYour time: .*13:00$/);
  });

  it("offers known zones with their current names, each once", () => {
    expect(ZONES).toEqual(expect.arrayContaining(["UTC", "Asia/Kolkata", "Europe/Berlin", "America/New_York"]));
    expect(new Set(ZONES).size).toBe(ZONES.length);
    for (const zone of ZONES) {
      expect(currentName(zone)).toBe(zone);
      expect(() => new Intl.DateTimeFormat("en", { timeZone: zone })).not.toThrow();
    }
  });
});

it("names states, also later ones", () => {
  expect(["SCHEDULED", "STARTED", "CANCELLED", "ENDED", "POSTPONED"].map((s) => eventLabel(`EVENT_STATUS_${s}` as Schemas["EventStatus"]))).toEqual([undefined, "Started", "Cancelled", "Over", "Unknown status"]);
});
