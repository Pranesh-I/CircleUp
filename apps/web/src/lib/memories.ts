import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { GROUP_PICTURE } from "@/lib/photo-upload";

const DAY_MS = 86_400_000;
const MOST_YEARS = 20;

/** The day on the calendar of this time zone, such as "2027-01-05". */
export function dayIn(zone: string, time: number | string | undefined): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone }).formatToParts(new Date(time ?? "")).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The days that today reminds of, the longest ago first. A day that does not exist, such as 30 February, is left out. */
export function occasions(today: string): { label: string; day: string }[] {
  const [year, month, day] = today.split("-").map(Number) as [number, number, number];
  const on = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  const same = (y: number, m: number) => { const found = on(y, m, day); return Number(found.slice(8)) === day ? [found] : []; };
  return [
    ...Array.from({ length: MOST_YEARS }, (_, i) => MOST_YEARS - i).flatMap((ago) => same(year - ago, month).map((found) => ({ label: ago === 1 ? "1 year ago" : `${ago} years ago`, day: found }))),
    ...same(year, month - 1).map((found) => ({ label: "1 month ago", day: found })),
    { label: "1 week ago", day: on(year, month, day - 7) },
  ];
}

export interface Candidates { photos: Schemas["Photo"][]; events: Pick<Schemas["Event"], "title" | "startTime">[] }

/** What the group did around those days: wide enough for the calendar of every time zone. Only days since the group exists are asked for. */
export async function loadCandidates(api: ApiClient, groupId: string, groupCreated: string | undefined, now: number): Promise<Candidates> {
  const since = Date.parse(groupCreated ?? "");
  const windows = occasions(new Date(now).toISOString().slice(0, 10)).map(({ day }) => Date.parse(day)).map((start) => [start - 2 * DAY_MS, start + 3 * DAY_MS] as const).filter(([, end]) => end > since);
  const found = await Promise.all(windows.map(async ([start, end]) => {
    const [after, before] = [new Date(start).toISOString(), new Date(end).toISOString()];
    const path = { groupId };
    const { photos } = await unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { path, query: { pageSize: 100, createAfter: after, createBefore: before } } }));
    const kept = photos.filter((photo) => photo.caption !== GROUP_PICTURE);
    // Only names the day. The photos are shown without it, for example while events are switched off.
    const events = kept.length ? await unwrap(api.GET("/v1/groups/{groupId}/events", { params: { path, query: { pageSize: 50, startAfter: after, startBefore: before } } })).then((list) => list.events, () => []) : [];
    return {
      photos: kept,
      events: events.filter((event) => event.status !== "EVENT_STATUS_CANCELLED").map(({ title, startTime }) => ({ title, startTime })),
    };
  }));
  const photos = new Map(found.flatMap((one) => one.photos).map((photo) => [photo.photoId, photo])); // The days around a week and a month ago can overlap.
  return { photos: [...photos.values()], events: found.flatMap((one) => one.events) };
}

export interface Memory { label: string; title?: string; photos: Candidates["photos"] }
/** The days of which there are photos, on the calendar of this person. */
export function remember({ photos, events }: Candidates, now: number, zone: string): Memory[] {
  return occasions(dayIn(zone, now)).map(({ label, day }) => ({
    label, title: events.find((event) => dayIn(zone, event.startTime) === day)?.title, photos: photos.filter((photo) => dayIn(zone, photo.createTime) === day),
  })).filter((memory) => memory.photos.length);
}
