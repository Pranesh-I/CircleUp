import "server-only";
import { timingSafeEqual } from "node:crypto";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { ApiError } from "@/lib/api/errors";
import { config } from "./config";
import type { Session } from "./session-store";

/**
 * Refuse a write that did not come from our own page. Three independent checks: the cookie is
 * SameSite=Lax, the browser states our origin, and the page knows the session's secret token.
 */
export function assertSameOrigin(request: Request): void {
  // Browsers send Origin with every request that is not GET or HEAD.
  if (request.headers.get("origin") !== config().appOrigin) throw rejected();
}

export function assertCsrfToken(request: Request, session: Session): void {
  const given = Buffer.from(request.headers.get(CSRF_HEADER) ?? "");
  const expected = Buffer.from(session.csrfToken);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw rejected();
}

const rejected = () => new ApiError(403, "CSRF_REJECTED", "The request did not come from this app");
