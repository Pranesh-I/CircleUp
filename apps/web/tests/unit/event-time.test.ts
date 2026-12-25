import { describe, expect, it } from "vitest";
import { describeReminder, formatEventTime, monthOf, timeZones, toInstant, toWallTime } from "@/lib/event-time";

describe("times of events", () => {
  it.each([
    ["2026-12-31T18:30", "Asia/Kolkata", "2026-12-31T13:00:00.000Z"],
    ["2027-01-01T00:00", "Pacific/Auckland", "2026-12-31T11:00:00.000Z"],
    ["2027-07-01T09:00", "America/New_York", "2027-07-01T13:00:00.000Z"],
    ["2027-01-01T09:00", "America/New_York", "2027-01-01T14:00:00.000Z"],
    ["2027-01-01T09:00", "UTC", "2027-01-01T09:00:00.000Z"],
  ])("reads %s in %s, and shows it again", (wall, zone, instant) => {
    expect(toInstant(wall, zone)).toBe(instant);
    expect(toWallTime(instant, zone)).toBe(wall);
  });

  it("handles the days on which clocks change", () => {
    expect(toInstant("2027-03-28T01:59", "Europe/Berlin")).toBe("2027-03-28T00:59:00.000Z");
    expect(toInstant("2027-03-28T02:30", "Europe/Berlin")).toBeUndefined(); // Skipped.
    expect(toInstant("2027-03-28T03:00", "Europe/Berlin")).toBe("2027-03-28T01:00:00.000Z");
    expect(toInstant("2027-10-31T02:30", "Europe/Berlin")).toBe("2027-10-31T00:30:00.000Z"); // The first of two.
    expect(toInstant("2027-10-31T03:00", "Europe/Berlin")).toBe("2027-10-31T02:00:00.000Z");
  });

  it.each(["", "2027-02-30T10:00x", "tomorrow", "2027-13-01T10:00"])("refuses %j", (wall) => expect(toInstant(wall, "UTC")).toBeUndefined());

  it("shows the time where the event is", () => {
    const text = formatEventTime("2026-12-31T18:00:00Z", "2026-12-31T20:00:00Z", "Asia/Kolkata");
    expect(text).toMatch(/31 Dec 2026.*23:30.*1 Jan 2027.*01:30/);
    expect(formatEventTime("2026-12-31T18:00:00Z", undefined, "Not/AZone")).toMatch(/18:00$/);
    expect(formatEventTime(undefined, undefined, "UTC")).toBe("Unknown time");
  });

  it("offers current names of zones", () => {
    expect(timeZones()).toEqual(expect.arrayContaining(["UTC", "Asia/Kolkata", "Europe/Berlin"]));
    expect(timeZones()).not.toContain("Asia/Calcutta");
  });

  it("describes reminders in the largest unit that fits", () => {
    expect([1, 10, 60, 90, 1440, 20_160].map(describeReminder)).toEqual(["1 minute before", "10 minutes before", "1 hour before", "90 minutes before", "1 day before", "2 weeks before"]);
  });

  it("finds the months around one", () => {
    expect(monthOf("2026-12")).toEqual({ name: "December 2026", startAfter: "2026-11-30T23:59:59.999Z", startBefore: "2027-01-01T00:00:00.000Z", previous: "2026-11", next: "2027-01" });
    expect(monthOf("2026-99", new Date("2027-01-15T00:00:00Z")).name).toBe("January 2027");
  });
});
