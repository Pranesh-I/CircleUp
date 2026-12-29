"use client";

import { useSyncExternalStore } from "react";
import { currentName } from "@/lib/event-time";

const never = () => () => undefined;

/** This device's time zone. Undefined on the server, which cannot know it, and for the first moment in the browser. */
export function useTimeZone(): string | undefined {
  return useSyncExternalStore(never, () => currentName(Intl.DateTimeFormat().resolvedOptions().timeZone), () => undefined);
}
