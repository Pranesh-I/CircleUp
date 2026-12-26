"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { changeLook } from "@/lib/look";
import { useIsReady } from "./button";
import { Icon, type IconName } from "./icon";
import Link from "./link";

const PLACES: [string, string, IconName][] = [["/", "Home", "home"], ["/settings", "Settings", "settings"], ["/profile", "Profile", "person"]];

/** Tabs at the bottom of a small screen, the sidebar on a wide one. Home stands apart at the top there. */
export function MainNavigation() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="menu">
      {PLACES.map(([href, label, icon]) => {
        // The list of all groups belongs to Home, and the debts to the profile. A group's own oval marks its pages.
        const isChosen = path === href || (href === "/" && path === "/groups") || (href === "/profile" && path === "/debts");
        return (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={`menu-item ${isChosen ? "is-chosen" : ""}`}>
            <Icon name={icon} /><span className="menu-label">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Only the pictures of the sidebar stay. The width follows `data-menu` of the page, which the server sets from the same cookie. */
export function MenuSwitch({ isNarrow: before }: { isNarrow: boolean }) {
  const [isNarrow, setIsNarrow] = useState(before);
  const isReady = useIsReady();
  return (
    <button
      type="button" disabled={!isReady} aria-label="Narrow menu" aria-pressed={isNarrow} className="menu-switch"
      onClick={() => {
        document.documentElement.dataset.menu = isNarrow ? "wide" : "narrow";
        changeLook({ isMenuNarrow: !isNarrow });
        setIsNarrow(!isNarrow);
      }}
    >
      <Icon name="menu" />
    </button>
  );
}
