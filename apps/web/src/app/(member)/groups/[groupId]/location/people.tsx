"use client";

import { useEffect, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Face } from "@/components/face";
import { Button } from "@/components/ui";
import type { Schemas } from "@/lib/api/client";
import { formatPlace } from "@/lib/device-position";
import { formatTime } from "@/lib/format";
import type { LiveState } from "@/lib/live-feed";

function ago(captured: string | undefined, now: number): string {
  const minutes = Math.floor((now - Date.parse(captured ?? "")) / 60_000);
  if (Number.isNaN(minutes)) return "at an unknown time";
  return minutes < 1 ? "less than a minute ago" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`;
}

export function People({ live, nameOf, show }: {
  live: LiveState & { restart: () => void }; nameOf: (accountId: string) => string; show?: (position: Schemas["Position"]) => void;
}) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const look = () => setNow(Date.now());
    const first = setTimeout(look, 0);
    const timer = setInterval(look, 10_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [live.people]);

  if (live.error?.reason === "REPLACED") {
    return (
      <div>
        <p className="mb-3 text-muted">The live positions are open in other tabs. To save connections, this one has stopped.</p>
        <Button variant="secondary" onClick={live.restart}>Show them here</Button>
      </div>
    );
  }
  if (live.status === "ended") return <ErrorNotice error={live.error} />;
  if (live.status === "connecting") return <p role="status" className="text-muted">{live.error ? "The connection was lost. Trying again…" : "Loading the live positions…"}</p>;
  if (live.people.length === 0) return <p className="text-muted">Nobody shares their location now.</p>;
  return (
    <ul className="divide-y divide-line">
      {live.people.map(({ sessionId, accountId, position, expireTime }) => (
        <li key={sessionId} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex min-w-0 items-center gap-3">
          <Face accountId={accountId} name={nameOf(accountId)} />
          <div className="min-w-0">
            <p className="font-medium break-words">{nameOf(accountId)}</p>
            <p className="text-sm text-muted">{now && `Updated ${ago(position?.captureTime, now)}. `}Shares until {formatTime(expireTime)}</p>
            {position && <p className="text-sm text-muted">{formatPlace(position)}{position.accuracyMeters ? `, within ${Math.ceil(position.accuracyMeters)} m` : ""}</p>}
          </div>
          </div>
          {show && position && <Button variant="secondary" aria-label={`Show ${nameOf(accountId)} on the map`} onClick={() => show(position)}>Show on map</Button>}
        </li>
      ))}
    </ul>
  );
}
