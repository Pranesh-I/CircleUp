import { type NextRequest, NextResponse } from "next/server";
import { CALL_PERMISSIONS, contentSecurityPolicy, isCallPage, SECURITY_HEADERS } from "@/lib/security-headers";
import { config as webConfig } from "@/server/config";

/** Security headers for every page. Sign-in is checked where data is read, not here. */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const { storageOrigin, livekitOrigin } = webConfig();
  const callOrigin = isCallPage(request.nextUrl.pathname) ? livekitOrigin : undefined;
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development", storageOrigin, callOrigin);
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", policy); // Next reads the nonce from here.
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  if (callOrigin) response.headers.set("Permissions-Policy", CALL_PERMISSIONS);
  return response;
}

export const config = { matcher: "/((?!_next/static|_next/image|icon.svg).*)" };
