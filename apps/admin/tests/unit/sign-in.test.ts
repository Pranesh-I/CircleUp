// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FakeOidc } from "../fakes/oidc.ts";
import { APP, Browser, signIn, startOidc } from "./helpers";

let oidc: FakeOidc;
let browser: Browser;
beforeAll(async () => { oidc = await startOidc(); });
afterAll(() => oidc.stop());
beforeEach(() => {
  browser = new Browser();
  oidc.idTokenOverrides = {};
  oidc.signWithWrongKey = false;
});

const SESSION = "circleup_admin_session";
const LOGIN = "circleup_admin_login";

async function start(returnTo = "/start") {
  const { GET } = await import("@/app/auth/login/route");
  const response = browser.accept(await GET(browser.request(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`)));
  return { response, url: new URL(response.headers.get("location")!) };
}
async function finish(url: URL) {
  const { GET } = await import("@/app/auth/callback/route");
  return browser.accept(await GET(browser.request(url.pathname + url.search)));
}

describe("sign-in", () => {
  it("starts an authorization-code flow with PKCE, state and nonce", async () => {
    const { response, url } = await start();
    expect(url.origin).toBe(oidc.origin);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code", redirect_uri: `${APP}/auth/callback`, code_challenge_method: "S256", scope: "openid email phone",
    });
    for (const name of ["state", "nonce", "code_challenge"]) expect(url.searchParams.get(name)!.length).toBeGreaterThan(20);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("creates a session and gives the browser only an opaque HttpOnly cookie", async () => {
    const response = await signIn(browser, oidc);
    expect(response.headers.get("location")).toBe(`${APP}/start`);
    const cookie = response.headers.getSetCookie().find((c) => c.startsWith(SESSION))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\/(;|$)/i);
    expect(browser.cookies.get(SESSION)).toMatch(/^[\w-]{43}$/);
    expect([...browser.cookies.keys()]).toEqual([SESSION]);

    const { sessions } = await import("@/server/session");
    const session = await sessions().get(browser.cookies.get(SESSION)!);
    expect(await oidc.userOf(session!.tokens.accessToken)).toBe("asha");
    expect(JSON.stringify([...response.headers])).not.toContain(session!.tokens.accessToken);
  });

  it("replaces the session ID at every sign-in", async () => {
    await signIn(browser, oidc);
    const first = browser.cookies.get(SESSION)!;
    await signIn(browser, oidc);
    expect(browser.cookies.get(SESSION)).not.toBe(first);
    const { sessions } = await import("@/server/session");
    expect(await sessions().get(first)).toBeUndefined();
  });

  it("refuses a callback that this browser did not start", async () => {
    const { url } = await start();
    const callback = oidc.authorize(url, "mallory");
    browser.cookies.clear();
    expect((await finish(callback)).headers.get("location")).toContain("/signin?reason=stale");
    expect(browser.cookies.has(SESSION)).toBe(false);
  });

  it("refuses a wrong state and forgets the attempt", async () => {
    const { url } = await start();
    const callback = oidc.authorize(url, "asha");
    callback.searchParams.set("state", "forged");
    expect((await finish(callback)).headers.get("location")).toContain("reason=failed");
    expect(browser.cookies.size).toBe(0);
  });

  it("refuses a code from another attempt", async () => {
    const other = oidc.authorize((await start()).url, "mallory");
    const { url } = await start();
    const callback = oidc.authorize(url, "asha");
    callback.searchParams.set("code", other.searchParams.get("code")!);
    expect((await finish(callback)).headers.get("location")).toContain("reason=failed");
    expect(browser.cookies.has(SESSION)).toBe(false);
  });

  it.each([
    ["another audience", { aud: "someone-else" }],
    ["another issuer", { iss: "https://evil.example" }],
    ["another nonce", { nonce: "replayed" }],
    ["an expired token", { exp: 1 }],
  ])("refuses an ID token with %s", async (_, claims) => {
    oidc.idTokenOverrides = claims;
    expect((await signIn(browser, oidc)).headers.get("location")).toContain("reason=failed");
    expect(browser.cookies.has(SESSION)).toBe(false);
  });

  it("refuses an ID token signed with an unknown key", async () => {
    oidc.signWithWrongKey = true;
    expect((await signIn(browser, oidc)).headers.get("location")).toContain("reason=failed");
    expect(browser.cookies.has(SESSION)).toBe(false);
  });

  it("explains a cancelled sign-in", async () => {
    const { url } = await start("/profile");
    const state = url.searchParams.get("state")!;
    const response = await finish(new URL(`${APP}/auth/callback?error=access_denied&state=${state}`));
    expect(response.headers.get("location")).toBe(`${APP}/signin?reason=denied&returnTo=%2Fprofile`);
    expect(browser.cookies.has(LOGIN)).toBe(false);
  });

  it("never redirects to another site", async () => {
    const response = await signIn(browser, oidc, "asha", "//evil.example/x");
    expect(response.headers.get("location")).toBe(`${APP}/`);
  });
});
