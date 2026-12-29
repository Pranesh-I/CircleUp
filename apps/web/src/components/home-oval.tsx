"use client";

import { useState } from "react";
import type { Colour } from "@/lib/colours";
import { moveStart, ON_OVAL } from "@/lib/look";
import { useIsReady } from "./button";
import { GroupCircle } from "./group-circle";
import type { PictureRef } from "./group-picture";
import { Icon } from "./icon";
import Link from "./link";
import { Unread } from "./unread";

export interface HomeGroup { groupId: string; name: string; colour: Colour; picture?: PictureRef; unread?: number }

/** The half oval of Home. Up to six groups stand on its line, spread around its middle. */
export function HomeOval({ groups }: { groups: HomeGroup[] }) {
  const [start, setStart] = useState(0);
  const isReady = useIsReady();
  const shown = groups.slice(start, start + ON_OVAL);
  const first = Math.floor((ON_OVAL - shown.length) / 2) + 1;
  const arrow = (step: 1 | -1) => (
    <button type="button" aria-label={step === 1 ? "Next group" : "Previous group"} className={`home-arrow home-at-${step === 1 ? 7 : 0}`}
      disabled={!isReady || moveStart(start, step, groups.length) === start} onClick={() => setStart(moveStart(start, step, groups.length))}>
      <Icon name={step === 1 ? "next" : "back"} />
    </button>
  );
  return (
    <section aria-labelledby="your-groups" className="home-oval">
      <div className="home-middle">
        <h1 id="your-groups">Your groups</h1>
        {groups.length === 0 && <p>You are not in a group yet. Create one, or open an invitation link that somebody sent you.</p>}
        <Link href={groups.length ? "/groups" : "/groups/new"} className="oval-pill">{groups.length ? "See all groups" : "Create a group"}</Link>
      </div>
      {groups.length > ON_OVAL && arrow(-1)}
      <ul>
        {shown.map((group, i) => (
          <li key={group.groupId} className={`home-group home-at-${first + i}`}>
            <Link href={`/groups/${encodeURIComponent(group.groupId)}/chat`}><GroupCircle name={group.name} colour={group.colour} picture={group.picture} /><span className="home-label">{group.name}</span><Unread count={group.unread} /></Link>
          </li>
        ))}
      </ul>
      {groups.length > ON_OVAL && arrow(1)}
    </section>
  );
}
