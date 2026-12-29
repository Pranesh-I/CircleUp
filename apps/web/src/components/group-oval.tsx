"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { initialsOf } from "@/lib/face";
import { countMembers } from "@/lib/format";
import { groupPages } from "@/lib/group-pages";
import { GroupPicture, type PictureRef } from "./group-picture";
import { Icon } from "./icon";
import Link from "./link";
import { Decode } from "./moving-text";
import { Unread } from "./unread";

/** The half oval at the top of a group's pages. The group itself, in the middle, leads to its members. A call has the whole page for itself. */
export function GroupOval({ base, name, picture, memberCount, canManage, hasCalls, unread }: { base: string; name: string; picture?: PictureRef; memberCount: number; canManage: boolean; hasCalls: boolean; /** As of the last time that the server drew this. */ unread: { count?: number } }) {
  const path = usePathname();
  // This stays while somebody goes from page to page. What was counted before they opened the chat, they have seen there.
  const [seen, setSeen] = useState<typeof unread>();
  const isChat = path === `${base}/chat`;
  if (isChat && seen !== unread) setSeen(unread);
  if (/\/calls\/[^/]+$/.test(path)) return null;
  const pages = groupPages(hasCalls);
  const item = (href: string, label: string, icon: Parameters<typeof Icon>[0]["name"], at: number) => {
    const isChosen = path.startsWith(href);
    return (
      <div key={label} className={`oval-item oval-${at} ${isChosen ? "is-chosen" : ""}`}>
        <Link href={href} aria-current={path === href ? "page" : undefined}><span className="oval-button"><Icon name={icon} /></span><span className="oval-label">{label}</span>{label === "Chat" && !isChat && seen !== unread && <Unread count={unread.count} />}</Link>
      </div>
    );
  };
  // The third place from both sides leaves the middle to the group itself.
  const places = [2, 3, 5, 6, 7];
  return (
    <div className="oval-frame">
      <div className="oval">
        <p className="oval-name"><Decode>{name}</Decode></p>
        <p className="text-sm font-medium">{countMembers(memberCount)}</p>
        {canManage && <Link href={`${base}/settings`} className="oval-pill"><Icon name="settings" />Group settings</Link>}
      </div>
      <nav aria-label="This group" className="oval-buttons">
        {item(`${base}/chat`, "Chat", "chat", 1)}
        {pages.map(([page, label, icon], i) => item(`${base}/${page}`, label, icon, places[i]!))}
        <div className={`oval-item oval-4 ${path === base ? "is-chosen" : ""}`}><Link href={base} aria-current={path === base ? "page" : undefined}><span aria-hidden="true" className="oval-group">{initialsOf(name) || "?"}<GroupPicture picture={picture} /></span><span className="oval-label">Members</span></Link></div>
      </nav>
    </div>
  );
}
