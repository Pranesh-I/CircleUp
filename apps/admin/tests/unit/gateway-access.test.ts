// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGateway } from "../fakes/gateway.ts";
import { TOKEN_START } from "../fakes/jwt.ts";
import type { FakeOidc } from "../fakes/oidc.ts";
import { APP, Browser, signIn, startOidc } from "./helpers";

let oidc: FakeOidc;
let gateway: FakeGateway;
let browser: Browser;
let username: string;
let session: { id: string; csrfToken: string };

beforeAll(async () => {
  oidc = await startOidc();
  gateway = await new FakeGateway(oidc).start();
  vi.stubEnv("GATEWAY_URL", gateway.origin);
});
afterAll(() => Promise.all([oidc.stop(), gateway.stop()]));

let count = 0;
async function newSession(tokenLifetime = 3600) {
  username = `user${(count += 1)}`;
  oidc.tokenLifetime.set(username, tokenLifetime);
  gateway.worldOf(username).register(username);
  gateway.worldOf(username).setPlatformAdmin(username);
  browser = new Browser();
  await signIn(browser, oidc, username);
  const { sessions } = await import("@/server/session");
  session = (await sessions().get(browser.cookies.get("circleup_admin_session")!))!;
  oidc.refreshCalls = 0;
  gateway.requests.length = 0;
}
beforeEach(() => newSession());

const good = () => ({ origin: APP, "x-csrf-token": session.csrfToken, "content-type": "application/json", "idempotency-key": "key-1" });
const DEFAULTS = {
  registrationMinimumAge: 18, joinMinimumAge: 18, groupMinimumSize: 2, groupMaximumSize: 20, locationEnabled: true, imagesEnabled: true, expensesEnabled: true, callsEnabled: true,
  eventsEnabled: true, acceptedImageTypes: ["IMAGE_TYPE_PNG"], maximumImageBytes: "10000000", groupStorageBytes: "1000000000", maximumCallParticipants: 8, maximumCallDurationSeconds: 3600,
};
const rules = () => ({ scope: "RULE_SCOPE_GLOBAL", rules: { ...DEFAULTS, callsEnabled: false }, expectedRevision: "1", reason: "Maintenance" });
async function publish(headers: Record<string, string | undefined> = {}, options: { path?: string; body?: string; method?: string } = {}) {
  const { POST } = await import("@/app/api/v1/[...path]/route");
  const merged = Object.fromEntries(Object.entries({ ...good(), ...headers }).filter(([, value]) => value !== undefined)) as Record<string, string>;
  return POST(browser.request(options.path ?? "/api/v1/admin/rules", {
    method: options.method ?? "POST", headers: merged, body: options.body ?? JSON.stringify(rules()),
  }));
}
const reason = async (response: Response) => [response.status, ((await response.json()) as { error: { reason: string } }).error.reason];
async function api() {
  const [{ gatewayApi }, { unwrap }] = await Promise.all([import("@/server/gateway"), import("@/lib/api/client")]);
  const client = gatewayApi(session.id);
  return { me: () => unwrap(client.GET("/v1/me")) };
}
async function sessionExists() {
  const { sessions } = await import("@/server/session");
  return (await sessions().get(session.id)) !== undefined;
}

describe("write proxy", () => {
  it("forwards a write with the access token and idempotency key, and returns no token", async () => {
    const response = await publish({ "x-request-id": "req-7" });
    expect(response.status).toBe(201);
    expect(response.headers.get("x-request-id")).toBe("req-7");
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ effective: { callsEnabled: false } });
    expect(text).not.toContain(TOKEN_START);
    expect(gateway.requests).toMatchObject([{ operation: "createRuleRevision", key: "key-1", authorization: expect.stringMatching(new RegExp(`^Bearer ${TOKEN_START}`)) }]);
  });

  it.each([
    ["no origin", { origin: undefined }],
    ["another origin", { origin: "https://evil.example" }],
    ["an opaque origin", { origin: "null" }],
    ["another port", { origin: "http://localhost:3000" }],
    ["no token", { "x-csrf-token": undefined }],
    ["a wrong token", { "x-csrf-token": "x".repeat(43) }],
  ])("refuses a request with %s", async (_, headers) => {
    expect(await reason(await publish(headers))).toEqual([403, "CSRF_REJECTED"]);
    expect(gateway.requests).toEqual([]);
  });

  it("refuses the CSRF token of another session", async () => {
    const mine = session.csrfToken;
    await newSession();
    expect(await reason(await publish({ "x-csrf-token": mine }))).toEqual([403, "CSRF_REJECTED"]);
  });

  it("refuses a request without a session", async () => {
    browser.cookies.clear();
    expect(await reason(await publish())).toEqual([401, "SESSION_EXPIRED"]);
  });

  it.each(["/api/v1/me", "/api/v1/groups", "/api/v1/admin/rules/../../me", "/api/v1/admin/rules/active", "/api/v1/admin/rules/", "/api/v1/admin/rules?x=1", "/api/v1/admin%2Frules"])("does not forward %s", async (path) => {
    expect(await reason(await publish({}, { path }))).toEqual([404, "NOT_FOUND"]);
    expect(gateway.requests).toEqual([]);
  });

  it("refuses a method that is not listed for the path", async () => {
    expect(await reason(await publish({}, { method: "DELETE" }))).toEqual([404, "NOT_FOUND"]);
  });

  it("refuses a large body", async () => {
    expect((await publish({}, { body: JSON.stringify({ reason: "x".repeat(70_000) }) })).status).toBe(413);
  });

  it("passes on the gateway's refusal", async () => {
    expect(await reason(await publish({}, { body: JSON.stringify({ ...rules(), reason: " " }) }))).toEqual([400, "INVALID_ARGUMENT"]);
  });

  it("never repeats a write by itself", async () => {
    gateway.failNext(username, "createRuleRevision", { status: 503, reason: "UNAVAILABLE" });
    expect(await reason(await publish())).toEqual([503, "UNAVAILABLE"]);
    expect(gateway.requests).toHaveLength(1);
  });
});

it("the person's role is not looked at here: Group refuses, and the refusal comes back", async () => {
  gateway.worldOf(username).setPlatformAdmin(username, false);
  expect(await reason(await publish())).toEqual([403, "PERMISSION_DENIED"]);
  expect(gateway.requests).toHaveLength(1);
});

describe("token refresh", () => {
  it("refreshes an expiring token once for simultaneous requests", async () => {
    await newSession(10);
    oidc.tokenLifetime.set(username, 3600);
    const { me } = await api();
    await Promise.all([me(), me(), me()]);
    expect(oidc.refreshCalls).toBe(1);
    await me();
    expect(oidc.refreshCalls).toBe(1);
  });

  it("refreshes and repeats a write once when the gateway refuses the token", async () => {
    await (await api()).me();
    gateway.rejectCurrentToken(username);
    gateway.requests.length = 0;
    expect((await publish()).status).toBe(201);
    expect(oidc.refreshCalls).toBe(1);
    expect(gateway.requests).toMatchObject([{ operation: "createRuleRevision", key: "key-1" }]);
  });

  it("ends the session when the provider refuses to refresh", async () => {
    await newSession(10);
    oidc.refreshFailure.set(username, "invalid_grant");
    await expect((await api()).me()).rejects.toMatchObject({ status: 401, reason: "SESSION_EXPIRED" });
    expect(await sessionExists()).toBe(false);
  });

  it("keeps the session while the provider is down", async () => {
    await newSession(1);
    oidc.refreshFailure.set(username, "unavailable");
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const { me } = await api();
    await expect(me()).rejects.toMatchObject({ status: 503 });
    expect(await sessionExists()).toBe(true);
    oidc.refreshFailure.delete(username);
    oidc.tokenLifetime.set(username, 3600);
    expect((await me()).account?.displayName).toBe(username);
  });

  it("uses the current token's last seconds while the provider is down", async () => {
    await newSession(20);
    oidc.refreshFailure.set(username, "unavailable");
    expect((await (await api()).me()).account).toBeDefined();
  });

  it("repeats a read once when a service is briefly unavailable", async () => {
    gateway.failNext(username, "getMyAccount", { status: 503, reason: "UNAVAILABLE" });
    expect((await (await api()).me()).account).toBeDefined();
    expect(gateway.requests).toHaveLength(2);
  });
});

describe("sign-out", () => {
  async function signOut(headers: Record<string, string> = good()) {
    const { POST } = await import("@/app/auth/logout/route");
    return browser.accept(await POST(browser.request("/auth/logout", { method: "POST", headers })));
  }

  it("ends the session here, revokes the grant and names the provider's sign-out page", async () => {
    oidc.revoked.length = 0;
    const url = new URL(((await (await signOut()).json()) as { redirectTo: string }).redirectTo);
    expect(url.origin + url.pathname).toBe(`${oidc.origin}/logout`);
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe(`${APP}/`);
    expect(await sessionExists()).toBe(false);
    expect(browser.cookies.size).toBe(0);
    expect(oidc.revoked).toHaveLength(1);
  });

  it("refuses a request that another site made", async () => {
    expect((await signOut({ ...good(), origin: "https://evil.example" })).status).toBe(403);
    expect((await signOut({ origin: APP })).status).toBe(403);
    expect(await sessionExists()).toBe(true);
  });

  it("succeeds when the session has already ended", async () => {
    await signOut();
    expect((await signOut()).status).toBe(200);
  });

  it("is not undone by a refresh that finishes later", async () => {
    await newSession(10);
    oidc.revoked.length = 0;
    const loading = (await api()).me();
    const { sessions } = await import("@/server/session");
    await sessions().delete(session.id);
    await expect(loading).rejects.toMatchObject({ reason: "SESSION_EXPIRED" });
    expect(await sessionExists()).toBe(false);
  });
});
