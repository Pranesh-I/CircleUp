"use client";

import { usePathname } from "next/navigation";
import { groupPages } from "@/lib/group-pages";
import { Icon, type IconName } from "./icon";
import Link from "./link";

export interface MyGroup { groupId: string; name: string }

const MAIN: [string, string, IconName][] = [["/groups", "Groups", "people"], ["/debts", "Debts", "money"], ["/profile", "Profile", "person"]];

/** The group whose pages are open. */
function openGroup(path: string): string | undefined {
  const id = /^\/groups\/([^/]+)/.exec(path)?.[1];
  return id && id !== "new" ? decodeURIComponent(id) : undefined;
}
const ITEM = "min-h-11 items-center gap-3 rounded-md px-3 hover:bg-tint";
const CHOSEN = "bg-tint font-bold text-accent";

/** Tabs at the bottom of a small screen, a part of the sidebar on a wide one. */
export function MainNavigation() {
  const path = usePathname();
  const isInGroup = openGroup(path) !== undefined;
  return (
    <nav
      aria-label="Main"
      className={`fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-line bg-page px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:static lg:flex-col lg:border-0 lg:bg-transparent lg:p-0 ${isInGroup ? "lg:order-2 lg:mt-auto" : ""}`}
    >
      {MAIN.map(([href, label, icon]) => {
        // Inside a group, the sidebar marks the group's page instead.
        const isChosen = path === href || path.startsWith(`${href}/`);
        return (
          <Link
            key={href} href={href} aria-current={path === href ? "page" : undefined}
            className={`flex min-w-18 flex-col justify-center text-xs lg:flex-row lg:justify-start lg:text-base ${ITEM} max-lg:gap-0 ${isChosen ? `font-bold text-accent ${isInGroup ? "lg:font-normal lg:text-ink" : "lg:bg-tint"}` : "text-muted lg:text-ink"}`}
          >
            <Icon name={icon} />{label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * The open group with its pages, and the other groups. Only on a wide screen: elsewhere the group's own page leads to them.
 * `groups` is undefined while they are loading or if they could not be loaded.
 */
export function GroupNavigation({ groups, isComplete = false, hasCalls }: { groups?: MyGroup[]; isComplete?: boolean; hasCalls: boolean }) {
  const path = usePathname();
  const groupId = openGroup(path);
  const group = groups?.find((one) => one.groupId === groupId);
  // Not one of this person's groups. The page says so.
  if (!groupId || (isComplete && !group)) return null;
  const base = `/groups/${encodeURIComponent(groupId)}`;
  const item = (href: string, label: string, icon?: IconName) => {
    const isChosen = href === base ? path === base || path.startsWith(`${base}/invitations`) : path.startsWith(href);
    return (
      <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={`flex ${ITEM} ${isChosen ? CHOSEN : ""}`}>
        {icon && <Icon name={icon} />}<span className="min-w-0 truncate">{label}</span>
      </Link>
    );
  };
  const others = groups?.filter((one) => one.groupId !== groupId) ?? [];
  return (
    <div className="hidden min-h-0 overflow-y-auto lg:order-1 lg:block">
      <nav aria-label="This group">
        {item(base, group?.name ?? "This group", "people")}
        {groupPages(hasCalls).map(([page, label, icon]) => item(`${base}/${page}`, label, icon))}
      </nav>
      {others.length > 0 && (
        <nav aria-label="Your other groups" className="mt-4">
          <p className="px-3 pb-1 text-sm text-muted">Your other groups</p>
          {others.map((one) => item(`/groups/${encodeURIComponent(one.groupId)}`, one.name))}
        </nav>
      )}
    </div>
  );
}
