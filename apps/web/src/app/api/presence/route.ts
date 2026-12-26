import { randomUUID } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { errorResponse } from "@/server/api-response";
import { assertCsrfToken, assertSameOrigin } from "@/server/csrf";
import { gatewayApi } from "@/server/gateway";
import { peekSession } from "@/server/session";

/** This person has a page in view. Pages say it by themselves, so it does not count as activity. */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const session = await peekSession(request);
    if (!session) throw new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");
    assertCsrfToken(request, session);
    await unwrap(gatewayApi(session.id).POST("/v1/me/presence", { params: { header: withKey(randomUUID()) } })).catch((error: unknown) => {
      // Somebody who still has to register is in no group, so nobody has to know.
      if (!(error instanceof ApiError && error.reason === "ACCOUNT_NOT_REGISTERED")) throw error;
    });
    return NextResponse.json({}, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
