import { type NextRequest, NextResponse } from "next/server";
import { ApiError, toApiError } from "@/lib/api/errors";
import { errorResponse } from "@/server/api-response";
import { isAllowed } from "@/server/bff-routes";
import { config } from "@/server/config";
import { assertCsrfToken, assertSameOrigin } from "@/server/csrf";
import { gatewayFetch } from "@/server/gateway";
import { requestSession } from "@/server/session";

const MAX_BODY_BYTES = 64 * 1024;
const FORWARDED_HEADERS = ["content-type", "idempotency-key", "x-request-id"];

async function readBody(request: NextRequest): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!request.body) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new ApiError(413, "INVALID_ARGUMENT", "Request body is too large");
    chunks.push(chunk);
  }
  return size ? new Uint8Array(Buffer.concat(chunks)) : undefined;
}

/** Forward a write from our own pages to the gateway, with the access token the browser never sees. */
async function forward(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const path = request.nextUrl.pathname.replace(/^\/api/, "");
    if (!isAllowed(request.method, path) || request.nextUrl.search) throw new ApiError(404, "NOT_FOUND", "No such route");
    const session = await requestSession(request);
    if (!session) throw new ApiError(401, "SESSION_EXPIRED", "Sign in to continue");
    assertCsrfToken(request, session);

    const headers = new Headers({ accept: "application/json" });
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const body = await readBody(request);
    const upstream = new Request(config().gatewayUrl + path, { method: request.method, headers, body });
    const response = await gatewayFetch(session.id, upstream);

    const requestId = response.headers.get("x-request-id") ?? "";
    const content: unknown = await response.json().catch(() => undefined);
    if (!response.ok) throw toApiError(response.status, content, requestId);
    // The change was made, but its result is unreadable: say that the outcome is unclear.
    if (content === undefined) throw new ApiError(502, "UNAVAILABLE", "Unreadable response", requestId);
    return NextResponse.json(content, { status: response.status, headers: { "Cache-Control": "no-store", "X-Request-ID": requestId } });
  } catch (error) {
    return errorResponse(error);
  }
}

export { forward as DELETE, forward as PATCH, forward as POST, forward as PUT };
