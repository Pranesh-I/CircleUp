"use client";

import { useEffect } from "react";
import { isCallPage } from "@/lib/security-headers";

/**
 * A browser takes the permissions for the microphone, the camera and LiveKit from the page that it loaded, and keeps them while the app
 * changes pages by itself. So the call page is always loaded as a whole, and so is the page after it.
 */
export function useOwnDocument(): void {
  useEffect(() => {
    const [loaded] = performance.getEntriesByType("navigation");
    if (loaded && !isCallPage(new URL(loaded.name).pathname)) window.location.reload();
    // The app never hears of a click on a link, so the browser follows it.
    const leave = (event: MouseEvent) => { if ((event.target as Element | null)?.closest?.("a[href]")) event.stopPropagation(); };
    window.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("click", leave, true);
      if (!isCallPage(window.location.pathname)) window.location.reload(); // The server led elsewhere.
    };
  }, []);
}
