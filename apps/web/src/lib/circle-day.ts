import type { Schemas } from "@/lib/api/client";
import { formatMoney } from "@/lib/money";

/** This close to the meeting point counts as there. Buildings and beaches are large, and phones are not exact. */
export const NEAR_METERS = 150;
/** A position that is less exact than this proves nothing. */
const VAGUE_METERS = 100;

type Spot = { latitude?: number; longitude?: number };
export interface Exact { latitude: number; longitude: number }

/** The meeting point on the map, if somebody has chosen one. */
export function spotOf(place: Schemas["Place"] | undefined): Exact | undefined {
  return place?.latitude === undefined || place.longitude === undefined ? undefined : { latitude: place.latitude, longitude: place.longitude };
}

/** As the crow flies. The API leaves out a coordinate of 0. */
export function metersBetween({ latitude: a = 0, longitude: b = 0 }: Spot, { latitude: c = 0, longitude: d = 0 }: Spot): number {
  const [north, south, across] = [a, c, d - b].map((degrees) => (degrees * Math.PI) / 180) as [number, number, number];
  const h = Math.sin((south - north) / 2) ** 2 + Math.cos(north) * Math.cos(south) * Math.sin(across / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function describeDistance(meters: number): string {
  if (meters < NEAR_METERS) return "almost there";
  if (meters < 950) return `${Math.round(meters / 50) * 50} m away`;
  return `${meters < 9_950 ? (meters / 1000).toFixed(1) : Math.round(meters / 1000)} km away`;
}

export const isThere = (position: Schemas["Position"], spot: Exact) => (position.accuracyMeters ?? 0) <= VAGUE_METERS && metersBetween(position, spot) <= NEAR_METERS;

export type Phase = "before" | "open" | "over";
/** Nothing for a cancelled event: it has no day. */
export function phaseOf({ status }: Pick<Schemas["Event"], "status">, day: Schemas["CircleDay"], now: number): Phase | undefined {
  if (status === "EVENT_STATUS_CANCELLED") return undefined;
  if (status === "EVENT_STATUS_ENDED" || now >= Date.parse(day.journeyCloseTime ?? "")) return "over";
  return now >= Date.parse(day.journeyOpenTime ?? "") ? "open" : "before";
}

/** What was spent. A group has one currency. */
export function totalOf(expenses: Pick<Schemas["Expense"], "amountMinor" | "currencyCode">[]): string | undefined {
  const [first] = expenses;
  return first && formatMoney(expenses.reduce((total, one) => total + BigInt(one.amountMinor), 0n), first.currencyCode);
}

export interface Story { facts: { value: string; label: string }[]; first?: string; text: string }
/** `arrived`: names, the first to arrive first. Without any, the answers count, and the story says so. Undefined when nothing is known. */
export function tellStory({ title, date, arrived, coming, photos, spent }: { title: string; date: string; arrived: string[]; coming: number; photos: number; spent?: string }): Story | undefined {
  const people = arrived.length || coming;
  const facts = [
    ...(people ? [{ value: String(people), label: `${people === 1 ? "friend" : "friends"} ${arrived.length ? "there" : "said yes"}` }] : []),
    ...(photos ? [{ value: String(photos), label: photos === 1 ? "photo" : "photos" }] : []),
    ...(spent ? [{ value: spent, label: "spent" }] : []),
  ];
  if (!facts.length) return undefined;
  const first = arrived.length > 1 ? `${arrived[0]!.replace(/ \(you\)$/, "")} arrived first 😄` : undefined;
  return { facts, first, text: [`${title}, ${date}: ${facts.map(({ value, label }) => `${value} ${label}`).join(", ")}.`, first, "Our Circle Day on CircleUp"].filter(Boolean).join("\n") };
}
