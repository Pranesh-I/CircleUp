import type { NextRequest } from "next/server";
import { mapResponse } from "@/server/map-response";
import { mapTile } from "@/server/map-source";

export async function GET(request: NextRequest, { params }: RouteContext<"/api/map/tiles/[z]/[x]/[y]">) {
  const { z, x, y } = await params;
  return mapResponse(request, () => mapTile(z, x, y));
}
