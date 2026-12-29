import { expect, it } from "vitest";
import { formatClock, formatDate, formatTime } from "@/lib/format";

const LATE = "2026-12-20T18:40:00Z"; // Ten past midnight in India.

it.each([
  ["Asia/Kolkata", "21 Dec 2026, 00:10", "00:10", "21 Dec 2026"], ["America/New_York", "20 Dec 2026, 13:40", "13:40", "20 Dec 2026"], [undefined, "20 Dec 2026, 18:40 UTC", "18:40 UTC", "20 Dec 2026"],
])("shows a moment in %s", (zone, time, clock, day) => expect([formatTime(LATE, zone), formatClock(LATE, zone), formatDate(LATE, zone)]).toEqual([time, clock, day]));

it("follows the change of the clocks", () => {
  expect([formatTime("2026-03-29T00:30:00Z", "Europe/Berlin"), formatTime("2026-03-29T01:30:00Z", "Europe/Berlin")]).toEqual(["29 Mar 2026, 01:30", "29 Mar 2026, 03:30"]);
});

it.each([undefined, "", "soon"])("has words for a time that is not known: %j", (time) => {
  expect([formatTime(time, "Asia/Kolkata"), formatClock(time), formatDate(time)]).toEqual(["an unknown time", "an unknown time", "an unknown date"]);
});
