import "server-only";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { config } from "./config";
import { MemorySessionStore, type Session, type SessionStore } from "./session-store";

// Next bundles routes and pages separately. A global keeps one store for the whole process.
const shared = globalThis as typeof globalThis & { circleupSessions?: SessionStore };

export function sessions(): SessionStore {
  const { sessionIdleMs: idleMs, sessionMaxMs: maxMs } = config();
  return (shared.circleupSessions ??= new MemorySessionStore({ idleMs, maxMs }));
}

/**
 * Never the names of the member app: on localhost, browsers share cookies between ports, and one app would sign the other out.
 * `__Host-` stops other subdomains from planting a cookie. Browsers accept it over https only.
 */
export function cookieName(name: "session" | "login"): string {
  return `${config().appOrigin.startsWith("https:") ? "__Host-" : ""}circleup_admin_${name}`;
}

export function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: config().appOrigin.startsWith("https:"),
    sameSite: "lax", // Strict would drop the cookies on the way back from the identity provider.
    path: "/",
    maxAge: maxAgeSeconds,
  } as const;
}

/** The session of the page being rendered. */
export async function currentSession(): Promise<Session | undefined> {
  const id = (await cookies()).get(cookieName("session"))?.value;
  return id ? sessions().get(id) : undefined;
}

export async function requestSession(request: NextRequest): Promise<Session | undefined> {
  const id = request.cookies.get(cookieName("session"))?.value;
  return id ? sessions().get(id) : undefined;
}

export function setSessionCookie(response: NextResponse, session: Session): void {
  response.cookies.set(cookieName("session"), session.id, cookieOptions(config().sessionMaxMs / 1000));
}

export function clearCookie(response: NextResponse, name: "session" | "login"): void {
  response.cookies.set(cookieName(name), "", cookieOptions(0));
}
