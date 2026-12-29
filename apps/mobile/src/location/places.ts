import type { Schemas } from "@/lib/api/client";

export type Position = Schemas["Position"];
export interface Place { id: string; accountId: string; kind: "pin" | "person"; text: string; position: Position }
type LngLat = [number, number];
export type View = { center: LngLat; zoom: number } | { bounds: [number, number, number, number] };

export const CLOSE_ZOOM = 15;
/** Faces closer than this cover each other. */
const FACE = 80;

export const at = ({ latitude = 0, longitude = 0 }: Position): LngLat => [longitude, latitude];

/** Where a place lies on the whole map at this zoom, in the units of the screen's layout. Web Mercator with tiles of 512. */
function project([longitude, latitude]: LngLat, zoom: number): { x: number; y: number } {
  const size = 512 * 2 ** zoom;
  const sine = Math.sin((Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180);
  return { x: ((longitude + 180) / 360) * size, y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * size };
}

/** Puts together people whose faces would cover each other. The first of a group decides, so the result does not depend on chance. */
export function gather(people: Place[], zoom: number): Place[][] {
  const groups: { x: number; y: number; members: Place[] }[] = [];
  for (const person of people) {
    const { x, y } = project(at(person.position), zoom);
    const near = groups.find((group) => Math.hypot(group.x - x, group.y - y) < FACE);
    if (near) near.members.push(person);
    else groups.push({ x, y, members: [person] });
  }
  return groups.map(({ members }) => members);
}

/** What the map shows first. Everybody in one spot would otherwise zoom in without an end. */
export function viewOf(places: Place[]): View | undefined {
  if (!places.length) return undefined;
  const [longitudes, latitudes] = [0, 1].map((axis) => places.map(({ position }) => at(position)[axis]!)) as [number[], number[]];
  const [west, south, east, north] = [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)];
  if (east - west < 0.005 && north - south < 0.005) return { center: [(west + east) / 2, (south + north) / 2], zoom: CLOSE_ZOOM };
  return { bounds: [west, south, east, north] };
}

/** About one metre. */
export const formatPlace = ({ latitude = 0, longitude = 0 }: Position) => `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

export function ago(captured: string | undefined, now: number): string {
  const minutes = Math.floor((now - Date.parse(captured ?? "")) / 60_000);
  if (Number.isNaN(minutes)) return "at an unknown time";
  return minutes < 1 ? "less than a minute ago" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`;
}

/** The time on this phone's clock, for things that end within hours. */
export function formatClock(time: string | number | undefined): string {
  const date = new Date(time ?? "");
  return Number.isNaN(date.getTime()) ? "an unknown time" : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
