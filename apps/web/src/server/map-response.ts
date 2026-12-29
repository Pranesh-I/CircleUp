import "server-only";
import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { errorResponse } from "./api-response";
import { countRequest } from "./map-source";
import { peekSession } from "./session";

/** A part of the map for a signed-in person. Not cached by the browser: the parts show where somebody has looked. */
export async function mapResponse(request: NextRequest, load: () => Promise<Uint8Array<ArrayBuffer>>): Promise<Response> {
  try {
    if (request.nextUrl.search) throw new ApiError(404, "NOT_FOUND", "No such route");
    const session = await peekSession(request);
    if (!session) throw new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");
    countRequest(session.id);
    return new Response(await load(), { headers: { "Content-Type": "application/x-protobuf", "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
