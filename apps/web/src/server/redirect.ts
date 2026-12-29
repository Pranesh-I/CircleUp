import "server-only";
import { NextResponse } from "next/server";
import { config } from "./config";

/** Redirect within this app. The request's own host is not trusted behind the edge proxy. */
export function redirectTo(path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, config().appOrigin), 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
