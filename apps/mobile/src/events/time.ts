import { currentName, formatEventTime, knownZone, toWallTime } from "@/lib/event-time";

/** This phone's time zone. */
export const phoneZone = () => currentName(new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");

/**
 * "Thu, 31 Dec 2026, 23:30 – 1 Jan …" The end is added by hand, because formatEventTime uses Intl's formatRange for it, which the phone's
 * JavaScript engine is reported not to have.
 */
export function describeTime(start: string | undefined, end: string | undefined, zone: string): string {
  const from = formatEventTime(start, undefined, zone);
  if (!start || !end || Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end))) return from;
  const [first, last] = [start, end].map((at) => toWallTime(at, knownZone(zone))) as [string, string];
  return `${from} – ${first.slice(0, 10) === last.slice(0, 10) ? last.slice(11) : formatEventTime(end, undefined, zone)}`;
}

/** Where the event is, and on this phone's clock if that differs. */
export function describeTimes({ startTime, endTime, timeZone }: { startTime?: string; endTime?: string; timeZone: string }, mine = phoneZone()): string {
  const there = describeTime(startTime, endTime, timeZone);
  const here = describeTime(startTime, endTime, mine);
  return `${there} (${currentName(timeZone)})${here === there ? "" : `\nYour time: ${here}`}`;
}
