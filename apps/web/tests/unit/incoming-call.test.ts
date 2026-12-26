// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { incomingIn } from "@/lib/calls";
import { FakeGateway } from "../fakes/gateway.ts";
import type { FakeLiveKit } from "../fakes/livekit.ts";
import type { FakeOidc } from "../fakes/oidc.ts";
import { Browser, signIn, startOidc } from "./helpers";

const message = (kind: "INCOMING_CALL" | "CALL_ENDED" | "EVENT_CREATED", call_id: string, group_id = "g") => ({ kind: `NOTIFICATION_KIND_${kind}` as const, data: { call_id, group_id } });

describe("the messages", () => {
  it("name the newest call first, once, without those that have ended", () => {
    expect(incomingIn([message("INCOMING_CALL", "c3"), message("CALL_ENDED", "c2"), message("INCOMING_CALL", "c2"), message("EVENT_CREATED", "c9"), message("INCOMING_CALL", "c3"), message("INCOMING_CALL", "c1")]))
      .toEqual([{ groupId: "g", callId: "c3" }, { groupId: "g", callId: "c1" }]);
  });

  it.each([["", "g"], ["c", ""], ["../x", "g"], ["c", "g/../../me"]])("are ignored if they name no call: %j %j", (call, group) => expect(incomingIn([message("INCOMING_CALL", call, group)])).toEqual([]));
});

describe("GET /api/incoming-call", () => {
  let oidc: FakeOidc;
  let gateway: FakeGateway;
  let browser: Browser;
  let csrf: string;
  let groupId: string;
  let count = 0;

  beforeAll(async () => {
    oidc = await startOidc();
    // Only the place of LiveKit is needed: nobody connects here.
    gateway = await new FakeGateway(oidc, undefined, { origin: "ws://127.0.0.1:1", close: () => undefined, remove: () => undefined } as unknown as FakeLiveKit).start();
    vi.stubEnv("GATEWAY_URL", gateway.origin);
    vi.stubEnv("LIVEKIT_ORIGIN", "ws://127.0.0.1:1");
  });
  afterAll(() => Promise.all([oidc.stop(), gateway.stop()]));
  beforeEach(async () => {
    count += 1;
    gateway.register(`called${count}`, "Asha");
    gateway.register(`caller${count}`, "Ravi");
    groupId = gateway.createGroup("Hikers", [`caller${count}`, `called${count}`]);
    browser = new Browser();
    await signIn(browser, oidc, `called${count}`);
    const { sessions } = await import("@/server/session");
    csrf = (await sessions().peek(browser.cookies.get("circleup_session")!))!.csrfToken;
  });

  async function look(headers: Record<string, string> = { "x-csrf-token": csrf }) {
    const { GET } = await import("@/app/api/incoming-call/route");
    const response = await GET(browser.request("/api/incoming-call", { headers }));
    return { status: response.status, cache: response.headers.get("cache-control"), body: (await response.json()) as { call?: unknown; error?: { reason: string } } };
  }

  it("says who calls, and nothing that the page does not need", async () => {
    expect((await look()).body).toEqual({});
    const callId = gateway.callAs(groupId, `caller${count}`, "VIDEO");
    expect(await look()).toEqual({ status: 200, cache: "no-store", body: { call: { groupId, callId, kind: "CALL_KIND_VIDEO", isFromEvent: false, caller: "Ravi", group: "Hikers" } } });
  });

  it("does not believe a message about a call that no longer rings for this person", async () => {
    const callId = gateway.callAs(groupId, `caller${count}`);
    const { incomingCall } = await import("@/server/incoming-call");
    const { createApiClient } = await import("@/lib/api/client");
    const calls = { call: { callId, groupId, initiatorAccountId: "r", eventId: "", participants: [{ accountId: "me", status: "PARTICIPANT_STATUS_JOINED" }] } };
    const answers: Record<string, Response> = {
      "/v1/me/notifications": Response.json({ notifications: [message("INCOMING_CALL", "gone"), message("INCOMING_CALL", callId)] }), "/v1/me": Response.json({ account: { accountId: "me" } }),
      "/v1/groups/g/calls/gone": Response.json({ error: { reason: "NOT_A_MEMBER", message: "No" } }, { status: 403 }), [`/v1/groups/g/calls/${callId}`]: Response.json(calls),
    };
    expect(await incomingCall(createApiClient({ baseUrl: "http://api", fetch: async (request) => answers[new URL(request.url).pathname]! }))).toBeUndefined();
  });

  it("does not keep a session alive, and needs one with its secret", async () => {
    const { sessions } = await import("@/server/session");
    const [used, seen] = [vi.spyOn(sessions(), "get"), vi.spyOn(sessions(), "peek")];
    expect((await look()).status).toBe(200);
    expect(seen).toHaveBeenCalled();
    expect(used).not.toHaveBeenCalled();
    expect(await look({})).toMatchObject({ status: 403, body: { error: { reason: "CSRF_REJECTED" } } });
    browser.cookies.clear();
    expect(await look()).toMatchObject({ status: 401, body: { error: { reason: "SESSION_EXPIRED" } } });
  });

  it("has nothing for an account that is not active", async () => {
    gateway.callAs(groupId, `caller${count}`);
    gateway.setAccountStatus(`called${count}`, "ACCOUNT_STATUS_SUSPENDED");
    expect(await look()).toMatchObject({ status: 200, body: {} });
  });

  it("reports a failure instead of silence, so that a call goes on ringing", async () => {
    gateway.failNext(`called${count}`, "listNotifications", { status: 503, reason: "UNAVAILABLE" });
    gateway.failNext(`called${count}`, "listNotifications", { status: 503, reason: "UNAVAILABLE" });
    expect((await look()).status).toBe(503);
  });
});
