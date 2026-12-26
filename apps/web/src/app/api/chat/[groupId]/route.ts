import { type NextRequest, NextResponse } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { errorResponse } from "@/server/api-response";
import { loadChat } from "@/server/chat";
import { assertCsrfToken } from "@/server/csrf";
import { gatewayApi } from "@/server/gateway";
import { peekSession } from "@/server/session";

const QUERY = /^\?(after|before)=(\d{1,15})$/;

/** What changed in a conversation, for our own page. It asks by itself, so it does not count as activity. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
  try {
    const { groupId } = await params;
    const [, kind, number] = QUERY.exec(request.nextUrl.search) ?? [];
    if (!kind || !/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new ApiError(404, "NOT_FOUND", "No such route");
    const session = await peekSession(request);
    if (!session) throw new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");
    assertCsrfToken(request, session);
    const page = await loadChat(gatewayApi(session.id), groupId, kind === "after" ? { afterChange: number } : { beforeSequence: number });
    return NextResponse.json(page, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
