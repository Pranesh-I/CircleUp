import type { NextRequest } from "next/server";
import { safeReturnTo, signInPath } from "@/lib/return-to";
import { logFailure } from "@/server/log";
import { finishLogin, type LoginAttempt, OidcError } from "@/server/oidc";
import { redirectTo } from "@/server/redirect";
import { clearCookie, cookieName, requestSession, sessions, setSessionCookie } from "@/server/session";

function readAttempt(value: string | undefined): LoginAttempt | undefined {
  try {
    const attempt = JSON.parse(Buffer.from(value ?? "", "base64url").toString()) as Partial<LoginAttempt> | null;
    if (attempt?.state && attempt.nonce && attempt.verifier) {
      return { state: attempt.state, nonce: attempt.nonce, verifier: attempt.verifier, returnTo: safeReturnTo(attempt.returnTo) };
    }
  } catch {
    // Not ours.
  }
  return undefined;
}

export async function GET(request: NextRequest) {
  const attempt = readAttempt(request.cookies.get(cookieName("login"))?.value);
  if (!attempt) return redirectTo(signInPath("/", "stale"));

  let response;
  try {
    const tokens = await finishLogin(request.nextUrl.search, attempt);
    // A new ID at every sign-in, so that an ID known from before is worthless.
    const previous = await requestSession(request);
    if (previous) await sessions().delete(previous.id);
    response = redirectTo(attempt.returnTo);
    setSessionCookie(response, await sessions().create(tokens));
  } catch (error) {
    if (!(error instanceof OidcError)) throw error;
    logFailure("login_failed", { kind: error.kind, code: (error.cause as { code?: string }).code });
    response = redirectTo(signInPath(attempt.returnTo, error.kind === "rejected" ? "failed" : error.kind));
  }
  clearCookie(response, "login"); // One use, whatever the outcome.
  return response;
}
