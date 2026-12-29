/** Old names that browsers still report for these zones. */
const RENAMED: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu", "Asia/Rangoon": "Asia/Yangon", "Asia/Saigon": "Asia/Ho_Chi_Minh", "Europe/Kiev": "Europe/Kyiv",
};
const MINUTE = 60_000;
const DAY = 86_400_000;
/** What Event accepts: 5 × 366 days. */
export const MAXIMUM_AHEAD = 5 * 366 * DAY;
export const MAXIMUM_REMINDERS = 5;

export const currentName = (zone: string) => RENAMED[zone] ?? zone;

export function timeZones(): string[] {
  return [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone").map(currentName)])].sort();
}

/** A zone this computer does not know is shown in UTC. */
export function knownZone(zone: string): string {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return "UTC";
  }
}

/** What clocks in this zone show, as `<input type="datetime-local">` writes it. */
export function toWallTime(instant: string | number, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

/** The moment when clocks in this zone show this. The first of two when clocks go back. Undefined when they skip it. */
export function toInstant(wall: string, zone: string): string | undefined {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(wall)) return undefined;
  const asUtc = Date.parse(`${wall}Z`);
  if (Number.isNaN(asUtc)) return undefined;
  // The zone's distance from UTC a day before and a day after. A change of the clocks lies between them.
  const matches = [asUtc - DAY, asUtc + DAY].map((near) => asUtc - (Date.parse(`${toWallTime(near, zone)}Z`) - Math.floor(near / MINUTE) * MINUTE))
    .filter((instant) => toWallTime(instant, zone) === wall);
  return matches.length ? new Date(Math.min(...matches)).toISOString() : undefined;
}

export function formatEventTime(start: string | undefined, end: string | undefined, zone: string): string {
  const from = new Date(start ?? "");
  if (Number.isNaN(from.getTime())) return "Unknown time";
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: knownZone(zone), weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  return end ? format.formatRange(from, new Date(end)) : format.format(from);
}

const UNITS = [[10_080, "week"], [1440, "day"], [60, "hour"], [1, "minute"]] as const;

/** 1440: "1 day before". */
export function describeReminder(minutes: number): string {
  const [size, unit] = UNITS.find(([size]) => minutes % size === 0)!;
  const count = minutes / size;
  return `${count} ${unit}${count === 1 ? "" : "s"} before`;
}

/** The month (`2026-12`) with the moments around it, for the API's exclusive limits. */
export function monthOf(text: string | undefined, now = new Date()) {
  const month = text && /^20\d\d-(0[1-9]|1[0-2])$/.test(text) ? text : now.toISOString().slice(0, 7);
  const [year, number] = month.split("-").map(Number) as [number, number];
  const first = (offset: number) => Date.UTC(year, number - 1 + offset, 1);
  return {
    name: new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first(0)),
    startAfter: new Date(first(0) - 1).toISOString(), startBefore: new Date(first(1)).toISOString(),
    previous: new Date(first(-1)).toISOString().slice(0, 7), next: new Date(first(1)).toISOString().slice(0, 7),
  };
}

/** Since yesterday, so that an event that is going on is still there. */
export const comingUp = (now = Date.now()) => ({ startAfter: new Date(now - DAY).toISOString() });
