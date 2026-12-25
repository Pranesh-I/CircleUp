// @vitest-environment node
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { FakeGateway } from "../fakes/gateway.ts";
import type { FakeOidc } from "../fakes/oidc.ts";
import { APP, Browser, signIn, startOidc } from "./helpers";

const MINUTE = 60_000;
let oidc: FakeOidc;
let gateway: FakeGateway;

beforeAll(async () => {
  oidc = await startOidc({ SESSION_IDLE_MINUTES: "60", SESSION_MAX_MINUTES: "720" });
  gateway = await new FakeGateway(oidc).start();
  vi.stubEnv("GATEWAY_URL", gateway.origin);
});
afterEach(() => { vi.useRealTimers(); });
afterAll(() => Promise.all([oidc.stop(), gateway.stop()]));

it("sending positions keeps the session open; once sharing ends, the usual limit for inactivity counts again", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() }); // Only the clock: requests are real.
  const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);
  gateway.register("asha", "Asha");
  gateway.register("ravi", "Ravi");
  const groupId = gateway.createGroup("Hikers", ["asha", "ravi"]);
  const browser = new Browser();
  await signIn(browser, oidc, "asha");
  const { sessions } = await import("@/server/session");
  const { POST } = await import("@/app/api/v1/[...path]/route");
  const { id, csrfToken } = (await sessions().get(browser.cookies.get("circleup_session")!))!;
  const post = (path: string, body?: object) => POST(browser.request(`/api/v1/groups/${groupId}/location/sessions${path}`, {
    method: "POST", body: body ? JSON.stringify(body) : undefined,
    headers: { origin: APP, "sec-fetch-site": "same-origin", "content-type": "application/json", "x-csrf-token": csrfToken, "idempotency-key": crypto.randomUUID() },
  }));
  const publish = () => post(`/${sharing}/positions`, { sequence: String(Date.now()), position: { latitude: 12.5, longitude: 77.5, captureTime } });

  const started = await post("", { duration: "SHARING_DURATION_FOUR_HOURS", consent: true });
  expect(started.status).toBe(201);
  const sharing = ((await started.json()) as { session: { sessionId: string } }).session.sessionId;
  const captureTime = new Date().toISOString(); // The device lies still.
  for (let i = 0; i < 4; i += 1) {
    pass(50);
    expect((await publish()).status).toBe(202);
  }
  expect(await sessions().peek(id)).toBeDefined(); // After 200 minutes without a click.

  pass(41); // The four hours are over.
  expect((await publish()).status).toBe(422); // So the page stops sending.
  pass(59);
  expect(await sessions().peek(id)).toBeDefined();
  pass(1);
  expect(await sessions().peek(id)).toBeUndefined();
});
