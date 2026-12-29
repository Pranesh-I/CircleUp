import { type NextRequest, NextResponse } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { errorResponse } from "@/server/api-response";
import { config } from "@/server/config";
import { assertCsrfToken } from "@/server/csrf";
import { gatewayApi } from "@/server/gateway";
import { incomingCall } from "@/server/incoming-call";
import { peekSession } from "@/server/session";

/** Which call rings for this person now, for our own pages. They ask by themselves, so it does not count as activity. */
export async function GET(request: NextRequest) {
  try {
    if (!config().livekitOrigin || request.nextUrl.search) throw new ApiError(404, "NOT_FOUND", "No such route");
    const session = await peekSession(request);
    if (!session) throw new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");
    assertCsrfToken(request, session);
    return NextResponse.json({ call: await incomingCall(gatewayApi(session.id)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
