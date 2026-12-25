"use client";

import { useEffect, useRef } from "react";
import { Face } from "@/components/face";
import { ownColour } from "@/lib/colours";
import type { Person } from "@/lib/call-connection";

type Media = NonNullable<Person["picture"]>;

function useTrack<E extends HTMLMediaElement>(track: Media) {
  const element = useRef<E>(null);
  useEffect(() => {
    const shown = element.current!;
    track.attach(shown);
    return () => { track.detach(shown); };
  }, [track]);
  return element;
}
function Sound({ track }: { track: Media }) {
  return <audio ref={useTrack<HTMLAudioElement>(track)} autoPlay />;
}
function Picture({ track, isMe }: { track: Media; isMe: boolean }) {
  // The name stands below it. One's own picture is shown as in a mirror.
  return <video ref={useTrack<HTMLVideoElement>(track)} autoPlay playsInline muted aria-hidden="true" className={`absolute inset-0 size-full object-cover ${isMe ? "-scale-x-100" : ""}`} />;
}

export function PeopleInCall({ people, names }: { people: Person[]; names: Record<string, string> }) {
  return (
    <ul aria-label="In the call" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {people.map((one) => {
        const name = names[one.accountId] || "Unknown member";
        return (
          <li key={one.accountId} className="min-w-0">
            <div className={`call-tile colour-${ownColour(one.accountId)} ${one.isSpeaking ? "is-speaking" : ""}`}>
              {one.picture ? <Picture track={one.picture} isMe={one.isMe} /> : <Face name={name} />}
            </div>
            {one.sound && <Sound track={one.sound} />}
            <p className="mt-1.5 truncate font-medium">{name}</p>
            <p className="text-sm text-muted">{!one.hasMicrophone ? "Microphone off" : one.isSpeaking ? "Speaking" : "Microphone on"}</p>
          </li>
        );
      })}
    </ul>
  );
}
