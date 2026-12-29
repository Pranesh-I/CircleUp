// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { LiveMessage } from "@/lib/live-feed";
import { FakeGateway } from "../fakes/gateway.ts";
import { TOKEN_START } from "../fakes/jwt.ts";
import type { FakeOidc } from "../fakes/oidc.ts";
import { Browser, signIn, startOidc } from "./helpers";

// Longer than several waits of `until` in a row.
vi.setConfig({ testTimeout: 30_000 });

let oidc: FakeOidc;
let gateway: FakeGateway;
let browser: Browser;
let username: string;
let session: { id: string; csrfToken: string };
let groupId: string;

beforeAll(async () => {
  oidc = await startOidc({ SESSION_IDLE_MINUTES: "60" });
  gateway = await new FakeGateway(oidc).start();
  vi.stubEnv("GATEWAY_URL", gateway.origin);
});
afterAll(() => Promise.all([oidc.stop(), gateway.stop()]));

let count = 0;
async function begin(tokenLifetime = 3600) {
  username = `watcher${(count += 1)}`;
  oidc.tokenLifetime.set(username, tokenLifetime);
  gateway.register(username);
  gateway.register(`${username}-r`, "Ravi");
  gateway.register(`${username}-m`, "Meera");
  groupId = gateway.createGroup("Hikers", [`${username}-r`, username, `${username}-m`]);
  browser = new Browser();
  await signIn(browser, oidc, username);
  const { sessions } = await import("@/server/session");
  session = (await sessions().get(browser.cookies.get("circleup_session")!))!;
  gateway.requests.length = 0;
}
beforeEach(() => begin());

const opened: Stream[] = [];
afterEach(() => { for (const one of opened.splice(0)) one.leave.abort(); });

class Stream {
  readonly messages: LiveMessage[] = [];
  readonly leave = new AbortController();
  response!: Response;
  done = false;
  async open(headers: Record<string, string> = { "x-csrf-token": session.csrfToken }, path = `/api/location/${groupId}/stream`) {
    const { GET } = await import("@/app/api/location/[groupId]/stream/route");
    const request = browser.request(path, { headers });
    Object.defineProperty(request, "signal", { value: this.leave.signal });
    this.response = await GET(request, { params: Promise.resolve({ groupId: path.split("/")[3]! }) });
    opened.push(this);
    if (this.response.ok) void this.#read();
    return this;
  }
  async #read() {
    const decoder = new TextDecoder();
    for await (const chunk of this.response.body as unknown as AsyncIterable<Uint8Array>) {
      this.messages.push(...decoder.decode(chunk).split("\n\n").filter(Boolean).map((m) => JSON.parse(m.replace("data: ", "")) as LiveMessage));
    }
    this.done = true;
  }
  get closed() { return this.messages.find((m) => m.closed)?.closed; }
  get positions() { return this.messages.filter((m) => m.updated).map((m) => [m.updated!.position!.latitude, m.updated!.position!.longitude]); }
}
const open = () => new Stream().open();
const until = (check: () => void) => vi.waitFor(check, { timeout: 8000, interval: 20 });

it("brings the current positions, then changes and ends, and no token", async () => {
  const sessionId = gateway.shareAs(groupId, `${username}-r`, 12.5, 77.5);
  const stream = await open();
  expect(stream.response.headers.get("cache-control")).toBe("no-store, no-transform");
  await until(() => expect(stream.positions).toEqual([[12.5, 77.5]]));
  await new Promise((resolve) => setTimeout(resolve, 5));
  gateway.shareAs(groupId, `${username}-r`, 12.6, 77.6);
  await until(() => expect(stream.positions).toHaveLength(2));
  gateway.endSharing(groupId, `${username}-r`);
  await until(() => expect(stream.messages).toContainEqual({ ended: sessionId }));
  expect(JSON.stringify(stream.messages)).not.toContain(TOKEN_START);
  expect(gateway.requests).toMatchObject([{ operation: "watchLiveLocations", authorization: expect.stringMatching(new RegExp(`^Bearer ${TOKEN_START}`)) }]);
});

it("is for signed-in people and our own pages only", async () => {
  expect((await new Stream().open({})).response.status).toBe(403);
  expect((await new Stream().open({ "x-csrf-token": "x".repeat(43) })).response.status).toBe(403);
  expect((await new Stream().open(undefined, "/api/location/a%2Fb/stream")).response.status).toBe(404);
  browser.cookies.clear();
  expect((await open()).response.status).toBe(401);
  expect(gateway.requests).toEqual([]);
});

it("ends at once when the member is removed, and says why", async () => {
  gateway.shareAs(groupId, `${username}-r`, 12.5, 77.5);
  const stream = await open();
  await until(() => expect(stream.positions).toHaveLength(1));
  const removed = Date.now();
  gateway.removeFromGroup(groupId, username);
  await until(() => expect(stream.done).toBe(true));
  expect(stream.closed).toBe("NOT_A_MEMBER");
  expect(Date.now() - removed).toBeLessThan(1000); // Location's and the gateway's own part is tested there.
  expect((await open().then(async (s) => { await until(() => expect(s.done).toBe(true)); return s; })).closed).toBe("NOT_A_MEMBER");
});

it("ends with the web session", async () => {
  const stream = await open();
  await until(() => expect(gateway.watching(username)).toBe(1));
  const { sessions } = await import("@/server/session");
  await sessions().delete(session.id);
  await until(() => expect(stream.closed).toBe("SESSION_EXPIRED"));
  await until(() => expect(gateway.watching(username)).toBe(0));
});

it("does not keep an unused session alive", async () => {
  const { MemorySessionStore } = await import("@/server/session-store");
  vi.useFakeTimers();
  try {
    const store = new MemorySessionStore({ idleMs: 1000, maxMs: 10_000 });
    const { id } = await store.create({ accessToken: "a", expiresAt: 0 });
    vi.advanceTimersByTime(600);
    expect(await store.peek(id)).toBeDefined();
    vi.advanceTimersByTime(600);
    expect(await store.peek(id)).toBeUndefined();
  } finally {
    vi.useRealTimers();
  }
});

it("ends with the token that opened it, although the session has a newer one", async () => {
  await begin(2);
  oidc.tokenLifetime.set(username, 2);
  const stream = await open(); // Refreshes first, because so little time is left.
  await until(() => expect(gateway.watching(username)).toBe(1));
  oidc.tokenLifetime.set(username, 3600);
  const [{ gatewayApi }, { unwrap }] = await Promise.all([import("@/server/gateway"), import("@/lib/api/client")]);
  await unwrap(gatewayApi(session.id).GET("/v1/me")); // The session now holds a token for an hour.
  expect(oidc.refreshCalls).toBeGreaterThan(0);
  expect(stream.closed).toBeUndefined();
  await until(() => expect(stream.closed).toBe("RENEW"));
  await until(() => expect(gateway.watching(username)).toBe(0));
});

it("refreshes a token that the gateway refuses, once", async () => {
  const first = await open();
  await until(() => expect(gateway.watching(username)).toBe(1));
  first.leave.abort();
  gateway.rejectCurrentToken(username);
  oidc.refreshCalls = 0;
  const stream = await open();
  await until(() => expect(stream.messages).toContainEqual({ alive: true }));
  expect(oidc.refreshCalls).toBe(1);
});

it("ends when the gateway falls silent or goes away, and leaves nothing open", async () => {
  const silent = await open();
  await until(() => expect(silent.messages).toContainEqual({ alive: true }));
  gateway.silence(username);
  const since = Date.now();
  await until(() => expect(silent.closed).toBe("UNAVAILABLE"));
  expect(Date.now() - since).toBeLessThan(2600);
  gateway.silence(username, false);
  // The gateway notices a closed connection a little later. Until then it would be taken for the next one.
  await until(() => expect(gateway.watching(username)).toBe(0));

  const dropped = await open();
  await until(() => expect(gateway.watching(username)).toBe(1));
  gateway.dropConnections(username);
  await until(() => expect(dropped.closed).toBe("UNAVAILABLE"));
  await until(() => expect(gateway.watching(username)).toBe(0));

  const left = await open();
  await until(() => expect(gateway.watching(username)).toBe(1));
  left.leave.abort();
  await until(() => expect(gateway.watching(username)).toBe(0));
});

it("allows three open maps in one session; a fourth takes the place of the oldest", async () => {
  const streams: Stream[] = [];
  for (let i = 0; i < 4; i += 1) {
    streams.push(await open());
    await until(() => expect(streams.at(-1)!.messages).toContainEqual({ alive: true }));
  }
  await until(() => expect(streams.map((s) => s.closed)).toEqual(["REPLACED", undefined, undefined, undefined]));
  await until(() => expect(gateway.watching(username)).toBe(3));
});

it("writes no position, group, person or token to the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  gateway.shareAs(groupId, `${username}-r`, 12.345678, 77.654321);
  gateway.failNext(username, "watchLiveLocations", { status: 503, reason: "UNAVAILABLE" });
  const refused = await open();
  await until(() => expect(refused.done).toBe(true)); // Otherwise the next one may meet the failure instead.
  const stream = await open();
  await until(() => expect(stream.positions).toHaveLength(1));
  gateway.dropConnections(username);
  await until(() => expect(stream.done).toBe(true));
  const text = JSON.stringify(log.mock.calls);
  for (const secret of ["12.345678", "77.654321", groupId, username, TOKEN_START]) expect(text).not.toContain(secret);
});
