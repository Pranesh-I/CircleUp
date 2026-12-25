// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import type { FakeOidc } from "../fakes/oidc.ts";
import { Browser, signIn, startOidc } from "./helpers";

let oidc: FakeOidc;
beforeAll(async () => { oidc = await startOidc({ APP_ORIGIN: "https://app.example.com" }); });
afterAll(() => oidc.stop());

it("uses Secure, host-bound cookies on https", async () => {
  const browser = new Browser();
  const response = await signIn(browser, oidc);
  expect(response.headers.get("location")).toBe("https://app.example.com/start");
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith("__Host-circleup_admin_session="))!;
  expect(cookie).toMatch(/Secure/i);
  expect(cookie).not.toMatch(/Domain/i);
});

it("sends people back to the sign-in page while the provider is down, and recovers", async () => {
  await oidc.stop();
  const { vi } = await import("vitest");
  vi.resetModules();
  const { GET } = await import("@/app/auth/login/route");
  const down = await GET(new Browser().request("/auth/login?returnTo=/start"));
  expect(down.headers.get("location")).toBe("https://app.example.com/signin?reason=unavailable&returnTo=%2Fstart");
  await oidc.start(Number(new URL(oidc.origin).port));
  const up = await GET(new Browser().request("/auth/login"));
  expect(up.headers.get("location")).toContain(oidc.origin);
});
