// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGateway } from "../fakes/gateway.ts";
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
  gateway.register(username);
  browser = new Browser();
  await signIn(browser, oidc, username);
  const { sessions } = await import("@/server/session");
  session = (await sessions().get(browser.cookies.get("circleup_admin_session")!))!;
  oidc.refreshCalls = 0;
  gateway.requests.length = 0;
}
beforeEach(() => newSession());

const good = () => ({ origin: APP, "x-csrf-token": session.csrfToken, "content-type": "application/json", "idempotency-key": "key-1" });
async function api() {
  const [{ gatewayApi }, { unwrap }] = await Promise.all([import("@/server/gateway"), import("@/lib/api/client")]);
  const client = gatewayApi(session.id);
  return { me: () => unwrap(client.GET("/v1/me")) };
}
async function sessionExists() {
  const { sessions } = await import("@/server/session");
  return (await sessions().get(session.id)) !== undefined;
}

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
