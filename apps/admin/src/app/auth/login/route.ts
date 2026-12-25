import { type NextRequest, NextResponse } from "next/server";
import { safeReturnTo, signInPath } from "@/lib/return-to";
import { logFailure } from "@/server/log";
import { beginLogin, OidcError } from "@/server/oidc";
import { redirectTo } from "@/server/redirect";
import { cookieName, cookieOptions } from "@/server/session";

const ATTEMPT_SECONDS = 10 * 60;

export async function GET(request: NextRequest) {
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  try {
    const { url, attempt } = await beginLogin(returnTo);
    const response = NextResponse.redirect(url, 303);
    response.headers.set("Cache-Control", "no-store");
    const value = Buffer.from(JSON.stringify(attempt)).toString("base64url");
    response.cookies.set(cookieName("login"), value, cookieOptions(ATTEMPT_SECONDS));
    return response;
  } catch (error) {
    if (!(error instanceof OidcError)) throw error;
    logFailure("login_start_failed", { kind: error.kind });
    return redirectTo(signInPath(returnTo, "unavailable"));
  }
}
