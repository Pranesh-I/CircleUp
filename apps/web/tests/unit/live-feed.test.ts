// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveFeed, type LiveMessage, type LiveState } from "@/lib/live-feed";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** The server's end of each connection. */
function setup() {
  const connections: { send: (...messages: LiveMessage[]) => void; signal: AbortSignal }[] = [];
  const states: LiveState[] = [];
  const feed = new LiveFeed(async (signal) => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      connections.push({ signal, send: (...messages) => controller.enqueue(new TextEncoder().encode(messages.map((m) => `data: ${JSON.stringify(m)}\n\n`).join(""))) });
    },
  })), (state) => states.push(state));
  const last = () => { const { status, people, error } = states.at(-1)!; return [status, people.map((p) => p.sessionId).join(), error?.reason]; };
  return { feed, connections, states, last };
}
const at = (sessionId: string): LiveMessage => ({ updated: { accountId: "a", sessionId, position: { latitude: 1, longitude: 2 } } });
const settle = () => vi.advanceTimersByTimeAsync(0);

it("shows positions while the server confirms them, and none two seconds after its last word", async () => {
  const { feed, connections, last } = setup();
  feed.start();
  await settle();
  connections[0]!.send(at("s1"), at("s2"));
  await settle();
  expect(last()).toEqual(["live", "s1,s2", undefined]);
  for (let i = 0; i < 6; i += 1) {
    await vi.advanceTimersByTimeAsync(1500);
    connections[0]!.send({ alive: true });
    await settle();
  }
  expect(last()).toEqual(["live", "s1,s2", undefined]);
  await vi.advanceTimersByTimeAsync(1999);
  expect(last()[1]).toBe("s1,s2");
  await vi.advanceTimersByTimeAsync(1);
  expect(last()).toEqual(["connecting", "", "NETWORK"]);
  expect(connections[0]!.signal.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(connections).toHaveLength(2);
  feed.stop();
});

it("forgets one person who stops, and everybody when access ends", async () => {
  const { feed, connections, last } = setup();
  feed.start();
  await settle();
  connections[0]!.send(at("s1"), at("s2"), { ended: "s1" });
  await settle();
  expect(last()).toEqual(["live", "s2", undefined]);
  connections[0]!.send({ closed: "NOT_A_MEMBER" });
  await settle();
  expect(last()).toEqual(["ended", "", "NOT_A_MEMBER"]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(connections).toHaveLength(1); // And does not try again.
});

it("opens a new connection at once when the token ended, without a gap", async () => {
  const { feed, connections, states, last } = setup();
  feed.start();
  await settle();
  connections[0]!.send(at("s1"));
  await settle();
  const before = states.length;
  connections[0]!.send({ closed: "RENEW" });
  await settle();
  expect(connections).toHaveLength(2);
  expect(states).toHaveLength(before);
  await vi.advanceTimersByTimeAsync(2000); // No answer: nothing may be shown any longer.
  expect(last()).toEqual(["connecting", "", undefined]);
  feed.stop();
});

it("waits longer after each failure, and reports nothing after it was stopped", async () => {
  const open = vi.fn(async () => { throw new TypeError("offline"); });
  const states: LiveState[] = [];
  const feed = new LiveFeed(open, (state) => states.push(state));
  feed.start();
  await vi.advanceTimersByTimeAsync(7_000);
  expect(open).toHaveBeenCalledTimes(4); // After 0, 1, 3 and 7 seconds.
  feed.stop();
  const before = states.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(open).toHaveBeenCalledTimes(4);
  expect(states).toHaveLength(before);
});
