import "server-only";
import { NextResponse } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { logFailure } from "./log";

/** The gateway's error format, for failures this app detects itself. */
export function errorResponse(error: unknown): NextResponse {
  let known: ApiError;
  if (error instanceof ApiError) {
    known = error;
  } else {
    logFailure("unhandled_api_error", { name: error instanceof Error ? error.name : typeof error });
    known = new ApiError(500, "INTERNAL", "Internal error");
  }
  const { status, reason, message, requestId } = known;
  return NextResponse.json({ error: { code: reason, reason, message, requestId } }, { status, headers: { "Cache-Control": "no-store" } });
}
