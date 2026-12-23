import { type NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/server/api-response";
import { assertCsrfToken, assertSameOrigin } from "@/server/csrf";
import { revoke, signOutUrl } from "@/server/oidc";
import { clearCookie, requestSession, sessions } from "@/server/session";

const REVOKE_WAIT_MS = 3_000;

/** End the session here first. What the provider does afterwards cannot undo that. */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const session = await requestSession(request);
    if (session) {
      assertCsrfToken(request, session);
      await sessions().delete(session.id);
      const { refreshToken } = session.tokens;
      if (refreshToken) await Promise.race([revoke(refreshToken), new Promise((resolve) => setTimeout(resolve, REVOKE_WAIT_MS))]);
    }
    const response = NextResponse.json({ redirectTo: (await signOutUrl())?.href ?? "/" }, { headers: { "Cache-Control": "no-store" } });
    clearCookie(response, "session");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
