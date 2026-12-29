"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { useCsrfToken } from "@/components/session";
import { browserApi } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";

/** Tells the server up to where this person has read: the newest message, while the end of the conversation is in view. */
export function useSeen(groupId: string, newest: number, isAtEnd: boolean): void {
  const csrfToken = useCsrfToken();
  const told = useRef(0);
  const tell = useEffectEvent(() => {
    if (!isAtEnd || newest <= told.current || document.visibilityState !== "visible") return;
    const before = told.current;
    told.current = newest;
    // Nobody waits for it. After a failure, the next message or the next look at the page tries again.
    unwrap(browserApi(csrfToken).POST("/v1/groups/{groupId}/messages/read", { params: { path: { groupId }, header: withKey(crypto.randomUUID()) }, body: { sequence: String(newest) } }))
      .catch(() => { if (told.current === newest) told.current = before; });
  });
  useEffect(() => tell(), [newest, isAtEnd]);
  useEffect(() => {
    const onLook = () => tell();
    document.addEventListener("visibilitychange", onLook);
    return () => document.removeEventListener("visibilitychange", onLook);
  }, []);
}
