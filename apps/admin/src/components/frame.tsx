"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { SECTIONS } from "@/lib/sections";
import { useIsReady } from "./button";
import { Icon } from "./icon";
import Link from "./link";
import { SignOutButton } from "./sign-out-button";
import { VARIANTS } from "./variants";

/** The sidebar. Below 1024 px it is behind a button. */
export function Sidebar() {
  const path = usePathname();
  const isReady = useIsReady();
  // Open for this page only: following a link closes it.
  const [openOn, setOpenOn] = useState<string>();
  const isOpen = openOn === path;
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-side px-4.5 py-2 max-lg:border-b max-lg:border-line lg:sticky lg:top-0 lg:h-dvh lg:flex-col lg:flex-nowrap lg:items-stretch lg:justify-start lg:overflow-y-auto lg:px-3.5 lg:py-5">
      <Link href="/start" className="inline-flex min-h-11 items-center text-[1.375rem] font-extrabold text-accent lg:px-3">CircleUp admin</Link>
      <button type="button" disabled={!isReady} aria-expanded={isOpen} aria-controls="menu" className={`${VARIANTS.secondary} lg:hidden`} onClick={() => setOpenOn(isOpen ? undefined : path)}>Menu</button>
      <div id="menu" className={`w-full lg:flex lg:grow lg:flex-col ${isOpen ? "" : "max-lg:hidden"}`}>
        <nav aria-label="Main">
          {SECTIONS.map(({ href, label, icon }) => {
            const isChosen = path === href || path.startsWith(`${href}/`);
            return (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-md px-3 hover:bg-tint ${isChosen ? "bg-tint font-bold text-accent" : ""}`}>
                <Icon name={icon} />{label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-3 pb-2 lg:mt-auto lg:px-3 lg:pt-3"><SignOutButton /></div>
      </div>
    </header>
  );
}
