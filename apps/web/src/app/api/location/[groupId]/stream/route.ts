import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { errorResponse } from "@/server/api-response";
import { assertCsrfToken } from "@/server/csrf";
import { liveStream } from "@/server/live-stream";
import { peekSession } from "@/server/session";

/** Live positions for our own pages. The one read that a browser makes itself, because a page cannot wait for it. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/location/[groupId]/stream">) {
  try {
    const { groupId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId) || request.nextUrl.search) throw new ApiError(404, "NOT_FOUND", "No such route");
    const session = await peekSession(request);
    if (!session) throw new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");
    assertCsrfToken(request, session);
    return new Response(liveStream(session, groupId, request.signal), {
      // no-transform and the last header: nothing on the way may collect or compress the messages.
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
