"use client";

import { formatTime } from "@/lib/format";
import { useTimeZone } from "./use-time-zone";

/** A moment on the viewer's own clock. For the first moment in UTC, which it then says, because the server cannot know the zone. */
export function Time({ at }: { at: string | undefined }) {
  return <time dateTime={at}>{formatTime(at, useTimeZone())}</time>;
}
