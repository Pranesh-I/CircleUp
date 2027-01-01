"use client";

import { Card } from "@/components/ui";
import { useTimeZone } from "@/components/use-time-zone";
import { type Candidates, remember } from "@/lib/memories";
import { ChatPhoto } from "../chat/chat-photo";

const MOST_PHOTOS = 4;

/** What the group did on this day. Only the browser knows which day it is for this person. */
export function Memories({ groupId, candidates, now }: { groupId: string; candidates: Candidates; now: number }) {
  const zone = useTimeZone();
  if (!zone) return null;
  return remember(candidates, now, zone).map(({ label, title, photos }) => (
    <Card key={label} title={`${title ? `${label}: ${title}` : label} 📸`}>
      <ul className="day-photos">
        {photos.slice(0, MOST_PHOTOS).map(({ photoId, caption }) => <li key={photoId}><ChatPhoto groupId={groupId} photoId={photoId} label={caption || label} /></li>)}
      </ul>
      {photos.length > MOST_PHOTOS && <p className="text-sm text-muted">{photos.length} photos from that day are in the album.</p>}
    </Card>
  ));
}
