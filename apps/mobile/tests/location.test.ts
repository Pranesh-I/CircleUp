import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { EVERY_MS, LiveFeed, type LiveLocation, type LiveState, SILENCE_MS } from "@/location/live-feed";
import { mapStyle } from "@/location/map-style";
import { ago, CLOSE_ZOOM, formatClock, formatPlace, gather, type Place, viewOf } from "@/location/places";
import { type Ports, type Shared, Sharing } from "@/location/sharing";

const HERE = { latitude: 12.97, longitude: 77.59, accuracyMeters: 10, captureTime: "2026-12-26T10:00:00Z" };
const NOW = Date.parse("2026-12-26T10:00:00Z");
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers({ now: NOW }); });
afterEach(() => { vi.useRealTimers(); });

describe("places on the map", () => {
  const person = (id: string, latitude: number, longitude: number): Place => ({ id, accountId: id, kind: "person", text: id, position: { latitude, longitude } });

  it("puts faces together that would cover each other, and separates them closer in", () => {
    const people = [person("a", 12.97, 77.59), person("b", 12.9701, 77.5901), person("c", 13.2, 77.59)];
    const ids = (zoom: number) => gather(people, zoom).map((group) => group.map((one) => one.id).join(""));
    expect(ids(1)).toEqual(["abc"]);
    expect(ids(12)).toEqual(["ab", "c"]);
    expect(ids(20)).toEqual(["a", "b", "c"]);
  });

  it("shows everybody first, but does not zoom in without an end", () => {
    expect(viewOf([])).toBeUndefined();
    expect(viewOf([person("a", 10, 20)])).toEqual({ center: [20, 10], zoom: CLOSE_ZOOM });
    expect(viewOf([person("a", 10, 20), person("b", -5, 40)])).toEqual({ bounds: [20, -5, 40, 10] });
  });

  it("says places and times in words", () => {
    expect(formatPlace(HERE)).toBe("12.97000, 77.59000");
    expect([ago(HERE.captureTime, NOW + 59_000), ago(HERE.captureTime, NOW + 5 * 60_000), ago(HERE.captureTime, NOW + 125 * 60_000), ago(undefined, NOW)])
      .toEqual(["less than a minute ago", "5 min ago", "2 h 5 min ago", "at an unknown time"]);
    expect(formatClock(new Date(2026, 11, 26, 9, 5).getTime())).toBe("09:05");
    expect(formatClock(undefined)).toBe("an unknown time");
  });

  it("asks only the given origin for the map", () => {
    const addresses = JSON.stringify(mapStyle("https://map.test")).match(/https?:\/\/[^/"]+/g);
    expect(new Set(addresses)).toEqual(new Set(["https://map.test"]));
  });
});

describe("live positions", () => {
  const ANNA: LiveLocation = { accountId: "anna", sessionId: "s1", position: HERE };
  function watch(ask: () => Promise<LiveLocation[]>) {
    const states: LiveState[] = [];
    const feed = new LiveFeed(ask, (state) => states.push(state));
    return { feed, now: () => states.at(-1)! };
  }

  it("asks again and again, and shows only the latest answer", async () => {
    const ask = vi.fn(async () => [ANNA]);
    const { feed, now } = watch(ask);
    feed.start();
    await settle();
    expect(now()).toEqual({ status: "live", people: [ANNA] });
    ask.mockResolvedValue([]);
    await vi.advanceTimersByTimeAsync(EVERY_MS);
    expect(now()).toEqual({ status: "live", people: [] });
    feed.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("forgets everybody at once when access ends, and does not ask again", async () => {
    const ask = vi.fn(async () => [ANNA]);
    const { feed, now } = watch(ask);
    feed.start();
    await settle();
    ask.mockRejectedValue(new ApiError(403, "NOT_A_MEMBER", ""));
    await vi.advanceTimersByTimeAsync(EVERY_MS);
    expect(now()).toMatchObject({ status: "ended", people: [], error: { reason: "NOT_A_MEMBER" } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["fails", () => Promise.reject(new ApiError(503, "UNAVAILABLE", ""))],
    ["never answers", () => new Promise<LiveLocation[]>(() => undefined)],
  ])("forgets everybody within the limit when the server %s, and recovers", async (_, broken) => {
    const ask = vi.fn<() => Promise<LiveLocation[]>>(async () => [ANNA]);
    const { feed, now } = watch(ask);
    feed.start();
    await settle();
    ask.mockImplementation(broken);
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1);
    expect(now().people).toEqual([ANNA]);
    await vi.advanceTimersByTimeAsync(1);
    expect(now()).toMatchObject({ status: "connecting", people: [], error: { reason: "NETWORK" } });
    ask.mockImplementation(async () => [ANNA]);
    await vi.advanceTimersByTimeAsync(SILENCE_MS + EVERY_MS);
    expect(now()).toEqual({ status: "live", people: [ANNA] });
    feed.stop();
  });

  it("ignores an answer that arrives after it was stopped", async () => {
    let answer = (_: LiveLocation[]) => undefined as void;
    const { feed, now } = watch(() => new Promise((resolve) => { answer = resolve; }));
    feed.start();
    feed.stop();
    answer([ANNA]);
    await settle();
    expect(now()).toEqual({ status: "connecting", people: [] });
  });
});

describe("sharing one's own position", () => {
  const one = (id: string, minutes = 15): Shared => ({ sessionId: id, groupId: `group-${id}`, groupName: `Group ${id}`, expireTime: new Date(NOW + minutes * 60_000).toISOString() });
  function phone() {
    const ports = {
      publish: vi.fn<Ports["publish"]>(async () => undefined), stop: vi.fn<Ports["stop"]>(async () => undefined),
      startDevice: vi.fn(async () => undefined), stopDevice: vi.fn(async () => undefined),
    };
    return { ports, sharing: new Sharing(ports) };
  }
  const sequences = (ports: { publish: { mock: { calls: Parameters<Ports["publish"]>[] } } }) => ports.publish.mock.calls.map(([, sequence]) => Number(sequence));

  it("sends the first position at once, then at most every five seconds, with growing numbers", async () => {
    const { ports, sharing } = phone();
    await sharing.begin(one("a"), HERE);
    for (let second = 1; second <= 12; second += 1) {
      await vi.advanceTimersByTimeAsync(1_000);
      sharing.take(HERE);
    }
    expect(sequences(ports)).toEqual([NOW, NOW + 5_000, NOW + 10_000]);
    expect(ports.startDevice).toHaveBeenCalledOnce();
  });

  it("sends for several groups, and turns the phone's updates off after the last one", async () => {
    const { ports, sharing } = phone();
    await sharing.begin(one("a"), HERE);
    await sharing.begin(one("b"), HERE);
    expect(ports.publish.mock.calls.map(([to]) => to.sessionId)).toEqual(["a", "b"]);
    await sharing.stop("a");
    expect(ports.stopDevice).not.toHaveBeenCalled();
    await sharing.stop("b");
    expect(ports.stopDevice).toHaveBeenCalled();
    expect(sharing.state.sharing).toEqual([]);
  });

  it("replaces an earlier one in the same group", async () => {
    const { sharing } = phone();
    await sharing.begin(one("a"));
    await sharing.begin({ ...one("b"), groupId: "group-a" });
    expect([sharing.state.sharing.map((s) => s.sessionId), [...sharing.state.sending]]).toEqual([["b"], ["b"]]);
  });

  it("ends by itself when the time is up, without a timer", async () => {
    const { ports, sharing } = phone();
    await sharing.begin(one("a", 15), HERE);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    sharing.take(HERE);
    expect(sharing.state.sharing).toEqual([]);
    expect(ports.publish).toHaveBeenCalledOnce();
    expect(ports.stopDevice).toHaveBeenCalled();
  });

  it.each(["SHARING_ENDED", "NOT_A_MEMBER", "FEATURE_DISABLED"])("ends when the server says %s", async (reason) => {
    const { ports, sharing } = phone();
    ports.publish.mockRejectedValue(new ApiError(409, reason, ""));
    await sharing.begin(one("a"), HERE);
    await settle();
    expect(sharing.state.sharing).toEqual([]);
    expect(ports.stopDevice).toHaveBeenCalled();
  });

  it("goes on after a lost connection, and gets ahead of a device whose clock is fast", async () => {
    const { ports, sharing } = phone();
    ports.publish.mockRejectedValueOnce(new ApiError(0, "NETWORK", "")).mockRejectedValueOnce(new ApiError(409, "STALE_SEQUENCE", ""));
    await sharing.begin(one("a"), HERE);
    for (let round = 0; round < 2; round += 1) {
      await vi.advanceTimersByTimeAsync(5_000);
      sharing.take(HERE);
    }
    await settle();
    expect(sequences(ports)).toEqual([NOW, NOW + 5_000, NOW + 70_000]);
    expect(sharing.state.problem).toBeUndefined();
  });

  it("does not wait for ever for an answer", async () => {
    const { ports, sharing } = phone();
    ports.publish.mockImplementation(() => new Promise(() => undefined));
    await sharing.begin(one("a"), HERE);
    await vi.advanceTimersByTimeAsync(10_000);
    sharing.take(HERE);
    expect(ports.publish).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10_000);
    sharing.take(HERE);
    expect(ports.publish).toHaveBeenCalledTimes(2);
  });

  it("stays visible if stopping fails, so that the person can try again", async () => {
    const { ports, sharing } = phone();
    ports.stop.mockRejectedValueOnce(new ApiError(0, "NETWORK", ""));
    await sharing.begin(one("a"));
    expect(await sharing.stopAll()).toBe(false);
    expect(sharing.state.sharing).toHaveLength(1);
    expect(await sharing.stopAll()).toBe(true);
    expect(sharing.state.sharing).toEqual([]);
  });

  it("shows what was started elsewhere without sending for it, and not what was just stopped", async () => {
    const { ports, sharing } = phone();
    sharing.know([one("a"), one("b")]);
    expect([sharing.state.sharing.length, sharing.state.sending.size]).toEqual([2, 0]);
    await sharing.stop("a");
    sharing.know([one("a"), one("b")]);
    expect(sharing.state.sharing.map((s) => s.sessionId)).toEqual(["b"]);
    sharing.take(HERE);
    expect(ports.publish).not.toHaveBeenCalled();
  });

  it("keeps one that was started a moment ago when an older answer arrives", async () => {
    const { sharing } = phone();
    await sharing.begin(one("a"));
    sharing.know([]);
    expect(sharing.state.sharing).toHaveLength(1);
  });

  it("sends nothing after signing out", async () => {
    const { ports, sharing } = phone();
    await sharing.begin(one("a"), HERE);
    sharing.clear();
    await vi.advanceTimersByTimeAsync(10_000);
    sharing.take(HERE);
    expect(ports.publish).toHaveBeenCalledOnce();
    expect(ports.stopDevice).toHaveBeenCalled();
  });

  it("says that the phone does not report where it is", async () => {
    const { ports, sharing } = phone();
    ports.startDevice.mockRejectedValueOnce(new Error("no permission"));
    await sharing.begin(one("a"));
    expect(sharing.state.problem).toBe("device");
    sharing.take(HERE);
    expect(sharing.state.problem).toBeUndefined();
  });
});
