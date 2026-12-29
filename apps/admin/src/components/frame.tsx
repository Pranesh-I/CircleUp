"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { changeMenu, type MenuWidth } from "@/lib/menu";
import { SECTIONS } from "@/lib/sections";
import { useIsReady } from "./button";
import { Icon } from "./icon";
import Link from "./link";
import { SignOutButton } from "./sign-out-button";
import { ThemeButton } from "./theme";
import { VARIANTS } from "./variants";

/** The sidebar. Below 1024 px it is behind a button, above it can show only its pictures. */
export function Sidebar({ menu, isDark }: { menu: MenuWidth; isDark: boolean }) {
  const path = usePathname();
  const isReady = useIsReady();
  const [isNarrow, setIsNarrow] = useState(menu === "narrow");
  // Open for this page only: following a link closes it.
  const [openOn, setOpenOn] = useState<string>();
  const isOpen = openOn === path;
  return (
    <header className="sidebar">
      <Link href="/start" className="brand"><b>CircleUp</b>Admin</Link>
      <button type="button" disabled={!isReady} aria-label="Narrow menu" aria-pressed={isNarrow} className="menu-switch" onClick={() => { changeMenu(isNarrow ? "wide" : "narrow"); setIsNarrow(!isNarrow); }}><Icon name="menu" /></button>
      <button type="button" disabled={!isReady} aria-expanded={isOpen} aria-controls="menu" className={`${VARIANTS.secondary} lg:hidden`} onClick={() => setOpenOn(isOpen ? undefined : path)}>Menu</button>
      <div id="menu" className={`w-full lg:flex lg:grow lg:flex-col ${isOpen ? "" : "max-lg:hidden"}`}>
        <nav aria-label="Main" className="grid gap-1.5">
          {SECTIONS.map(({ href, label, icon }) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={`menu-item ${path === href || path.startsWith(`${href}/`) ? "is-chosen" : ""}`}>
              <Icon name={icon} /><span className="menu-label">{label}</span>
            </Link>
          ))}
        </nav>
        <div className="mt-1.5 grid gap-1.5 lg:mt-auto lg:pt-3"><ThemeButton isDark={isDark} /><SignOutButton isInMenu /></div>
      </div>
    </header>
  );
}
