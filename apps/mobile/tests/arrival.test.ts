import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { Arrival, type Goal } from "@/location/arrival";

const goal: Goal = { groupId: "g", eventId: "e", sessionId: "s", spot: { latitude: 12.97, longitude: 77.59 } };
const [there, far] = [{ latitude: 12.9701, longitude: 77.59, accuracyMeters: 10 }, { latitude: 13.2, longitude: 77.59, accuracyMeters: 10 }];
const refusal = (status: number, reason: string) => new ApiError(status, reason, "No");
let sending: Set<string>;
const arrive = vi.fn<(goal: Goal) => Promise<unknown>>();
const stop = vi.fn<(sessionId: string) => Promise<unknown>>();
let arrival: Arrival;

beforeEach(() => {
  vi.useFakeTimers({ now: 0, toFake: ["Date"] });
  sending = new Set(["s"]);
  arrive.mockReset().mockResolvedValue(undefined);
  stop.mockReset().mockResolvedValue(undefined);
  arrival = new Arrival({ isSending: (id) => sending.has(id), arrive, stop });
});
afterEach(() => void vi.useRealTimers());

it("says once that this person has arrived, and then stops sharing", async () => {
  arrival.watch(goal);
  await arrival.take(far);
  await arrival.take({ ...there, accuracyMeters: 900 }); // proves nothing
  expect(arrive).not.toHaveBeenCalled();
  await arrival.take(there);
  expect(arrive).toHaveBeenCalledExactlyOnceWith(goal);
  expect(stop).toHaveBeenCalledExactlyOnceWith("s");
  vi.setSystemTime(60_000);
  await arrival.take(there);
  expect(arrive).toHaveBeenCalledTimes(1);
});

it("tries again with a later position after a lost connection, and goes on sharing until then", async () => {
  arrive.mockRejectedValueOnce(new Error("offline"));
  arrival.watch(goal);
  await arrival.take(there);
  arrival.watch(goal); // the page is drawn again
  await arrival.take(there); // too soon
  expect(arrive).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
  vi.setSystemTime(11_000);
  await arrival.take(there);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("also stops sharing when the event is over", async () => {
  arrive.mockRejectedValue(refusal(409, "EVENT_NOT_OPEN"));
  arrival.watch(goal);
  await arrival.take(there);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("does nothing without somebody on the way, or after sharing has stopped", async () => {
  await arrival.take(there);
  arrival.watch(goal);
  arrival.forget();
  await arrival.take(there);
  arrival.watch(goal);
  sending.clear();
  await arrival.take(there);
  expect(arrive).not.toHaveBeenCalled();
});
