"use client";

import { useEffect } from "react";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { useCsrfToken } from "./session";

/** The server counts somebody as online for a little more than two of these. */
const EVERY_MS = 60_000;

/** Tells the other members of one's groups that this person is here, for as long as a page is in view. */
export function Presence() {
  const csrfToken = useCsrfToken();
  useEffect(() => {
    // Nobody waits for the answer, and the next one follows in a minute.
    const tell = () => { if (document.visibilityState === "visible") void fetch("/api/presence", { method: "POST", headers: { [CSRF_HEADER]: csrfToken } }).catch(() => undefined); };
    tell();
    const timer = setInterval(tell, EVERY_MS);
    document.addEventListener("visibilitychange", tell);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tell);
    };
  }, [csrfToken]);
  return null;
}
