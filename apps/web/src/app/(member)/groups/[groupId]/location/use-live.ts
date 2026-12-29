"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCsrfToken } from "@/components/session";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { LiveFeed, type LiveState } from "@/lib/live-feed";

const NOTHING: LiveState = { status: "connecting", people: [] };
/** The page itself is out of date then. */
const CHANGED = new Set(["NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "FEATURE_DISABLED", "ACCOUNT_NOT_ACTIVE"]);

/** Live positions while this tab is in view. In the background it neither keeps a connection nor any position. */
export function useLive(groupId: string, isOn: boolean): LiveState & { restart: () => void } {
  const csrfToken = useCsrfToken();
  const router = useRouter();
  const feed = useRef<LiveFeed>(undefined);
  const [state, setState] = useState(NOTHING);

  useEffect(() => {
    if (!isOn) return;
    const mine = new LiveFeed(
      (signal) => fetch(`/api/location/${encodeURIComponent(groupId)}/stream`, { headers: { [CSRF_HEADER]: csrfToken }, cache: "no-store", signal }),
      (next) => { setState(next); if (next.status === "ended" && CHANGED.has(next.error?.reason ?? "")) router.refresh(); },
    );
    feed.current = mine;
    const look = () => {
      if (document.visibilityState === "visible") return mine.start();
      mine.stop();
      setState(NOTHING);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      mine.stop();
      setState(NOTHING);
    };
  }, [groupId, isOn, csrfToken, router]);

  return { ...state, restart: useCallback(() => feed.current?.start(), []) };
}
