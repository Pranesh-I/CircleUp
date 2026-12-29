"use client";

import { useTimeZone } from "@/components/use-time-zone";
import { formatEventTime } from "@/lib/event-time";

/** The time on this device's clock, if it differs from the one where the event is. */
export function YourTime({ start, end, zone }: { start?: string; end?: string; zone: string }) {
  const mine = useTimeZone();
  if (!mine) return null;
  const text = formatEventTime(start, end, mine);
  return text === formatEventTime(start, end, zone) ? null : <p className="text-sm text-muted">Your time: {text}</p>;
}
