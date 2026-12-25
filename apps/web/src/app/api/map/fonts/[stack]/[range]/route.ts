import type { NextRequest } from "next/server";
import { mapResponse } from "@/server/map-response";
import { mapFont } from "@/server/map-source";

export async function GET(request: NextRequest, { params }: RouteContext<"/api/map/fonts/[stack]/[range]">) {
  const { stack, range } = await params;
  return mapResponse(request, () => mapFont(decodeURIComponent(stack), range));
}
