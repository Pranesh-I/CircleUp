"use client";

import { useState } from "react";
import { keepTheme } from "@/lib/menu";
import { wipe } from "@/lib/motion";
import { useIsReady } from "./button";
import { Icon } from "./icon";

/** Kept in this browser, so the server sends the next page in the right look at once. */
export function ThemeButton({ isDark: before }: { isDark: boolean }) {
  const [isDark, setDark] = useState(before);
  const isReady = useIsReady();
  return (
    <button
      type="button" role="switch" aria-checked={isDark} disabled={!isReady} className="menu-item"
      onClick={(event) => {
        void wipe(event.currentTarget.querySelector("svg") ?? event.currentTarget, () => {
          document.documentElement.dataset.theme = isDark ? "light" : "dark";
        });
        keepTheme(!isDark);
        setDark(!isDark);
      }}
    >
      <Icon name={isDark ? "sun" : "moon"} /><span className="menu-label">Dark mode</span>
    </button>
  );
}
