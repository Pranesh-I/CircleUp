"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { deviceError, toPosition } from "@/lib/device-position";
import { ErrorNotice } from "./error-notice";
import { Time } from "./time";
import { Button } from "./ui";
import { useAction } from "./use-action";

type Position = Schemas["Position"];
export interface Sharing { sessionId: string; groupId: string; groupName: string; expireTime: string }
const SEND_EVERY_MS = 5_000;
/** A device that lies still reports nothing new. Its position is repeated, so that the session does not end by inactivity while sharing goes on. */
const REPEAT_EVERY_MS = 60_000;

interface SharingState {
  sharing: Sharing[];
  /** Started here: this device sends its position from now on. */
  begin: (sharing: Sharing, position?: Position) => void;
  /** What the server knows, also from other devices. */
  know: (sharing: Sharing[]) => void;
  /** Where this device is, while it sends. */
  position?: Position;
  /** Whoever has arrived somewhere. False if it may still be visible to this group. */
  stopIn: (groupId: string) => Promise<boolean>;
  /** Before signing out. False if it may still be visible to others. */
  stopAll: () => Promise<boolean>;
}
const Context = createContext<SharingState>({ sharing: [], begin: () => undefined, know: () => undefined, stopIn: async () => true, stopAll: async () => true });
export const useSharing = () => useContext(Context);

/** One's own sharing, on every page: that it goes on must always be visible, with a way to stop it. Only in memory. */
export function SharingProvider({ children }: { children: ReactNode }) {
  const [sharing, setSharing] = useState<Sharing[]>([]);
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const [position, setPosition] = useState<Position>();
  const [deviceProblem, setDeviceProblem] = useState<ApiError>();
  const isSending = sending.size > 0;

  const know = useCallback((known: Sharing[]) => {
    // One that was started here a moment ago may be missing in an older answer. If it has ended, the next position is refused.
    setSharing((current) => [...known, ...current.filter((one) => sending.has(one.sessionId) && !known.some((k) => k.sessionId === one.sessionId))]);
  }, [sending]);
  const send = useCallback((sessionId: string) => setSending((current) => new Set(current).add(sessionId)), []);
  const begin = useCallback((started: Sharing, first?: Position) => {
    // A second one in the same group ends the first.
    setSharing((current) => [...current.filter((one) => one.groupId !== started.groupId), started]);
    if (first) setPosition(first);
    send(started.sessionId);
  }, [send]);
  const forget = useCallback((sessionId: string) => {
    setSharing((current) => current.filter((one) => one.sessionId !== sessionId));
    setSending((current) => new Set([...current].filter((id) => id !== sessionId)));
  }, []);

  useEffect(() => {
    if (!isSending || !navigator.geolocation) return;
    const watch = navigator.geolocation.watchPosition(
      (found) => { setPosition(toPosition(found)); setDeviceProblem(undefined); },
      (error) => setDeviceProblem(deviceError(error.code)),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    return () => {
      navigator.geolocation.clearWatch(watch);
      setPosition(undefined);
      setDeviceProblem(undefined);
    };
  }, [isSending]);

  const next = Math.min(...sharing.map((one) => Date.parse(one.expireTime)));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => {
      for (const one of sharing) if (Date.parse(one.expireTime) <= Date.now()) forget(one.sessionId);
    }, Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [next, sharing, forget]);

  // Stopping twice does no harm, so each may have a key of its own.
  const { run } = useAction((api, all: Sharing[]) => Promise.all(all.map(({ groupId, sessionId }) => unwrap(
    api.POST("/v1/groups/{groupId}/location/sessions/{sessionId}/stop", { params: { path: { groupId, sessionId }, header: withKey(crypto.randomUUID()) } }),
  ))));
  const stopSome = useEffectEvent(async (groupId?: string) => {
    const some = sharing.filter((one) => !groupId || one.groupId === groupId);
    if (!some.length) return true;
    let isStopped = false;
    await run(some, () => { isStopped = true; for (const one of some) forget(one.sessionId); });
    return isStopped;
  });
  const stopRef = useRef<(groupId?: string) => Promise<boolean>>(async () => true);
  useEffect(() => { stopRef.current = (groupId) => stopSome(groupId); }, []);

  const value = useMemo(() => ({ sharing, position, begin, know, stopIn: (groupId: string) => stopRef.current(groupId), stopAll: () => stopRef.current() }), [sharing, position, begin, know]);
  return (
    <Context value={value}>
      {sharing.length > 0 && (
        <section aria-label="Your location" className="border-b border-line bg-tint">
          <ul className="divide-y divide-line px-4.5 lg:px-10">
            {sharing.map((one) => (
              <SharingBar
                key={one.sessionId} sharing={one} isSending={sending.has(one.sessionId)} position={position} deviceProblem={deviceProblem}
                onSend={() => send(one.sessionId)} onEnded={() => forget(one.sessionId)}
              />
            ))}
          </ul>
        </section>
      )}
      {children}
    </Context>
  );
}

/** Hands over what the server knows when the page is loaded or refreshed. */
export function KnownSharing({ sharing }: { sharing: Sharing[] }) {
  const { know } = useSharing();
  const take = useEffectEvent(() => know(sharing));
  useEffect(() => take(), [sharing]);
  return null;
}

function SharingBar({ sharing, isSending, position, deviceProblem, onSend, onEnded }: {
  sharing: Sharing; isSending: boolean; position?: Position; deviceProblem?: ApiError; onSend: () => void; onEnded: () => void;
}) {
  const { groupId, sessionId, groupName, expireTime } = sharing;
  const path = { groupId, sessionId };
  const stop = useAction((api, _: null, key) => unwrap(
    api.POST("/v1/groups/{groupId}/location/sessions/{sessionId}/stop", { params: { path, header: withKey(key) } }),
  ));
  const publish = useAction((api, body: Schemas["PublishPositionBody"], key) => unwrap(
    api.POST("/v1/groups/{groupId}/location/sessions/{sessionId}/positions", { params: { path, header: withKey(key) }, body }),
  ));
  const sent = useRef({ at: 0, sequence: 0, lead: 0 });
  const [round, setRound] = useState(0);
  const latest = useRef(position);
  useEffect(() => { latest.current = position; }, [position]);

  const send = useEffectEvent(() => {
    const now = latest.current;
    if (!now) return;
    const { sequence, lead } = sent.current;
    const next = Math.max(Date.now() + lead, sequence + 1);
    sent.current = { at: Date.now(), sequence: next, lead };
    void publish.run({ sequence: String(next), position: now }, () => {
      if (latest.current !== now) setRound((count) => count + 1);
    }, (error) => {
      const { reason, isAmbiguous } = error instanceof ApiError ? error : { reason: "", isAmbiguous: true };
      if (["SHARING_ENDED", "NOT_FOUND", "NOT_A_MEMBER", "GROUP_NOT_ACTIVE", "FEATURE_DISABLED"].includes(reason)) return onEnded();
      // Another device whose clock is ahead has sent before.
      if (reason === "STALE_SEQUENCE") sent.current.lead = lead * 2 + 60_000;
      if (isAmbiguous || reason === "STALE_SEQUENCE" || latest.current !== now) setRound((count) => count + 1);
    });
  });
  useEffect(() => {
    if (!isSending || !position) return;
    const timer = setTimeout(() => send(), Math.max(0, sent.current.at + SEND_EVERY_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [isSending, position, round]);
  useEffect(() => {
    if (!isSending) return;
    const timer = setInterval(() => { if (Date.now() - sent.current.at >= REPEAT_EVERY_MS) setRound((count) => count + 1); }, REPEAT_EVERY_MS / 4);
    return () => clearInterval(timer);
  }, [isSending]);

  const failure = publish.error instanceof ApiError && publish.error.reason === "STALE_SEQUENCE" ? undefined : publish.error;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium break-words">You share your location with {groupName}</p>
          <p className="text-sm text-muted">
            Until <Time at={expireTime} />. {isSending ? "This device sends it while CircleUp is open." : "This page does not send it. The last position stays visible to the group."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isSending && <Button variant="secondary" aria-label={`Send my location to ${groupName} from this device`} onClick={onSend}>Send from this device</Button>}
          <Button variant="danger" aria-label={`Stop sharing with ${groupName}`} disabled={stop.pending} onClick={() => void stop.run(null, onEnded)}>
            {stop.pending ? "Stopping…" : "Stop sharing"}
          </Button>
        </div>
      </div>
      {(stop.error || (isSending && (deviceProblem || failure))) ? (
        <div className="mt-3">
          <ErrorNotice
            error={stop.error ?? deviceProblem ?? failure}
            messages={{ INVALID_ARGUMENT: "Your position was refused. Check that the date and time of this device are right." }}
          />
        </div>
      ) : null}
    </li>
  );
}
