import { NextRequest, type NextResponse } from "next/server";
import { vi } from "vitest";
import { FakeOidc } from "../fakes/oidc.ts";

export const APP = "http://localhost:3000";

/** Start the fake provider and point the app at it. Import server modules only after this. */
export async function startOidc(environment: Record<string, string> = {}): Promise<FakeOidc> {
  const oidc = await new FakeOidc(environment.APP_ORIGIN ?? APP).start();
  const values = { APP_ORIGIN: APP, GATEWAY_URL: "http://127.0.0.1:9", OIDC_ISSUER: oidc.origin, OIDC_CLIENT_ID: oidc.clientId, ...environment };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
  vi.spyOn(console, "error").mockImplementation(() => {});
  return oidc;
}

export class Browser {
  readonly cookies = new Map<string, string>();

  request(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): NextRequest {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    return new NextRequest(new URL(path, APP), { ...init, headers: { ...init.headers, ...(cookie && { cookie }) } });
  }

  accept<T extends NextResponse>(response: T): T {
    for (const { name, value, maxAge } of response.cookies.getAll()) {
      if (maxAge === 0) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
}

export async function signIn(browser: Browser, oidc: FakeOidc, username = "asha", returnTo = "/groups"): Promise<NextResponse> {
  const login = await import("@/app/auth/login/route");
  const callback = await import("@/app/auth/callback/route");
  const started = browser.accept(await login.GET(browser.request(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`)));
  const back = oidc.authorize(new URL(started.headers.get("location")!), username);
  return browser.accept(await callback.GET(browser.request(back.pathname + back.search)));
}
