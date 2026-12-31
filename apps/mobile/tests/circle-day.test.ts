import { describe, expect, it } from "vitest";
import { describeDistance, isThere, metersBetween, phaseOf, spotOf, tellStory, totalOf } from "@/events/circle-day";

const BEACH = { latitude: 13.05, longitude: 80.2824 };

describe("the way there", () => {
  it("measures distances", () => {
    expect(metersBetween(BEACH, BEACH)).toBe(0);
    expect(metersBetween({ latitude: 0, longitude: 0 }, { latitude: 1 }) / 1000).toBeCloseTo(111.2, 1); // One degree. What is left out is 0.
    expect(metersBetween({ latitude: 0, longitude: 179.5 }, { latitude: 0, longitude: -179.5 }) / 1000).toBeCloseTo(111.2, 1); // Across the date line.
    expect([20, 149, 340, 940, 951, 1_240, 9_960].map(describeDistance)).toEqual(["almost there", "almost there", "350 m away", "950 m away", "1.0 km away", "1.2 km away", "10 km away"]);
  });
  it("notices an arrival only from an exact position nearby", () => {
    const near = { ...BEACH, latitude: BEACH.latitude + 0.001 }; // About 111 m.
    expect(isThere({ ...near, accuracyMeters: 20 }, BEACH)).toBe(true);
    expect(isThere({ ...near, accuracyMeters: 400 }, BEACH)).toBe(false);
    expect(isThere({ ...BEACH, latitude: BEACH.latitude + 0.002, accuracyMeters: 5 }, BEACH)).toBe(false);
  });
  it("knows a meeting point only with both coordinates", () => {
    expect(spotOf({ name: "Beach", address: "" })).toBeUndefined();
    expect(spotOf({ name: "", address: "", latitude: 0, longitude: 0 })).toEqual({ latitude: 0, longitude: 0 });
  });
});

it("goes from before to open to over", () => {
  const day = { journeys: [], journeyOpenTime: "2027-01-02T00:00:00Z", journeyCloseTime: "2027-01-02T14:00:00Z" };
  const at = (time: string, status = "EVENT_STATUS_SCHEDULED") => phaseOf({ status: status as "EVENT_STATUS_SCHEDULED" }, day, Date.parse(time));
  expect([at("2027-01-01T23:59:59Z"), at("2027-01-02T00:00:00Z"), at("2027-01-02T14:00:00Z")]).toEqual(["before", "open", "over"]);
  expect([at("2027-01-02T10:00:00Z", "EVENT_STATUS_ENDED"), at("2027-01-02T10:00:00Z", "EVENT_STATUS_CANCELLED")]).toEqual(["over", undefined]);
});

describe("the story", () => {
  const day = { title: "Beach", date: "2 Jan 2027", arrived: [], coming: 0, photos: 0 };
  it("adds money exactly", () => {
    expect(totalOf([])).toBeUndefined();
    expect(totalOf([{ amountMinor: "90071992547409931", currencyCode: "INR" }, { amountMinor: "2", currencyCode: "INR" }])).toBe("INR 900,719,925,474,099.33");
  });
  it("tells who came, what they saw and what it cost", () => {
    const story = tellStory({ ...day, arrived: ["Ravi", "Asha (you)"], coming: 5, photos: 23, spent: "INR 2,400.00" });
    expect(story?.text).toBe("Beach, 2 Jan 2027: 2 friends there, 23 photos, INR 2,400.00 spent.\nRavi arrived first 😄\nOur Circle Day on CircleUp");
    expect(tellStory({ ...day, arrived: ["Asha (you)", "Ravi"] })?.first).toBe("Asha arrived first 😄");
  });
  it("claims nothing that nobody knows", () => {
    expect(tellStory(day)).toBeUndefined();
    expect(tellStory({ ...day, coming: 3 })?.facts).toEqual([{ value: "3", label: "friends said yes" }]);
    expect(tellStory({ ...day, arrived: ["Ravi"], photos: 1 })).toMatchObject({ first: undefined, facts: [{ value: "1", label: "friend there" }, { value: "1", label: "photo" }] });
  });
});
