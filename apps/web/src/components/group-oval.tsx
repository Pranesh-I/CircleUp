"use client";

import { usePathname } from "next/navigation";
import { initialsOf } from "@/lib/face";
import { countMembers } from "@/lib/format";
import { groupPages } from "@/lib/group-pages";
import { Icon } from "./icon";
import Link from "./link";

/** The half oval at the top of a group's pages. Chat is not built yet: its place belongs to the members until then. A call has the whole page for itself. */
export function GroupOval({ base, name, memberCount, canInvite, hasCalls }: { base: string; name: string; memberCount: number; canInvite: boolean; hasCalls: boolean }) {
  const path = usePathname();
  if (/\/calls\/[^/]+$/.test(path)) return null;
  const pages = groupPages(hasCalls);
  const item = (href: string, label: string, icon: Parameters<typeof Icon>[0]["name"], at: number) => {
    const isChosen = href === base ? path === base : path.startsWith(href);
    return (
      <li key={label} className={`oval-item oval-${at} ${isChosen ? "is-chosen" : ""}`}>
        <Link href={href} aria-current={path === href ? "page" : undefined}><span className="oval-button"><Icon name={icon} /></span><span className="oval-label">{label}</span></Link>
      </li>
    );
  };
  // The third place from both sides leaves the middle to the group itself.
  const places = [2, 3, 5, 6, 7];
  return (
    <div className="oval-frame">
      <div className="oval">
        <p className="oval-name">{name}</p>
        <p className="text-sm font-medium">{countMembers(memberCount)}</p>
        {canInvite && <Link href={`${base}/invitations`} className="oval-pill">Invite people</Link>}
      </div>
      <nav aria-label="This group">
        <ul>
          {item(base, "Members", "people", 1)}
          {pages.map(([page, label, icon], i) => item(`${base}/${page}`, label, icon, places[i]!))}
          <li className="oval-item oval-4"><Link href={base} aria-label={name}><span aria-hidden="true" className="oval-group">{initialsOf(name) || "?"}</span></Link></li>
        </ul>
      </nav>
    </div>
  );
}
