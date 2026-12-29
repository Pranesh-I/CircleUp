// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeOidc } from "../fakes/oidc.ts";
import { APP, Browser, signIn, startOidc } from "./helpers";

const TOKEN = "refresh-token-that-must-not-be-logged";
let oidc: FakeOidc;
beforeAll(async () => { oidc = await startOidc(); });
afterAll(() => oidc.stop());
beforeEach(() => {
  oidc.revoked.length = 0;
  oidc.revokeFailures.length = 0;
  oidc.revokeCalls = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const logs = () => vi.mocked(console.error).mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
async function revoke(delays?: number[]) {
  const oidcModule = await import("@/server/oidc");
  await oidcModule.revoke(TOKEN, delays ?? [1, 1, 1]);
}

describe("revoking a grant", () => {
  it("asks once and logs nothing when it works", async () => {
    await revoke();
    expect(oidc.revoked).toEqual([TOKEN]);
    expect(logs()).toEqual([]);
  });

  it.each(["unavailable", "throttled", "disconnect"] as const)("tries again after a temporary failure: %s", async (failure) => {
    oidc.revokeFailures.push(failure, failure);
    await revoke();
    expect(oidc.revokeCalls).toBe(3);
    expect(oidc.revoked).toEqual([TOKEN]);
    expect(logs()).toMatchObject([
      { event: "token_revocation_failed", kind: "unavailable", attempt: 1, final: "no" }, { kind: "unavailable", attempt: 2, final: "no" }]);
  });

  it("gives up after a fixed number of attempts, and says so", async () => {
    oidc.revokeFailures.push(...Array<"unavailable">(10).fill("unavailable"));
    await revoke();
    expect(oidc.revokeCalls).toBe(4);
    expect(oidc.revoked).toEqual([]);
    expect(logs().map((line) => line.final)).toEqual(["no", "no", "no", "yes"]);
  });

  it("does not repeat a refusal", async () => {
    oidc.revokeFailures.push("refused");
    await revoke();
    expect(oidc.revokeCalls).toBe(1);
    expect(logs()).toMatchObject([{ kind: "rejected", oauth: "invalid_client", status: 400, attempt: 1, final: "yes" }]);
  });

  it("logs a reason for every failure, never the token or the provider's text", async () => {
    oidc.revokeFailures.push("disconnect", "unavailable", "refused");
    await revoke();
    expect(logs()).toHaveLength(3);
    for (const line of logs()) expect(line.error).toEqual(expect.any(String));
    const text = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("bad ");
  });

  it("does not keep the person waiting at sign-out while it tries again", async () => {
    const browser = new Browser();
    await signIn(browser, oidc);
    const { sessions } = await import("@/server/session");
    const session = (await sessions().get(browser.cookies.get("circleup_admin_session")!))!;
    oidc.revokeFailures.push(...Array<"unavailable">(10).fill("unavailable"));
    const { POST } = await import("@/app/auth/logout/route");
    const started = Date.now();
    const response = await POST(browser.request("/auth/logout", { method: "POST", headers: { origin: APP, "x-csrf-token": session.csrfToken } }));
    expect(response.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(await sessions().get(session.id)).toBeUndefined();
  });
});
