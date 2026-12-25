"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Shows what is new when somebody comes back to the page. Not on a timer: that would keep a forgotten session signed in for ever. */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [router]);
  return null;
}
