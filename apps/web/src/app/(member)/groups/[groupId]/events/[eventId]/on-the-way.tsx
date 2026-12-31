"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Face } from "@/components/face";
import { Icon } from "@/components/icon";
import { useSharing } from "@/components/sharing";
import { Time } from "@/components/time";
import { toast } from "@/components/toasts";
import { Button, SelectField } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { describeDistance, type Exact, isThere, metersBetween } from "@/lib/circle-day";
import { currentPosition } from "@/lib/device-position";
import { MapView, type MapPlace } from "../../location/map-view";
import { useLive } from "../../location/use-live";

type Duration = NonNullable<Schemas["StartSharingBody"]["duration"]>;
type Step = NonNullable<Schemas["SetJourneyBody"]["step"]>;
/** Others leave and arrive while this page is open. */
const LOOK_EVERY_MS = 12_000;

/** Who is on the way, who is near and who has arrived. */
export function OnTheWay({ groupId, groupName, eventId, me, names, journeys, spot, placeName, hasMap, canGo }: {
  groupId: string; groupName: string; eventId: string; me: string; names: Record<string, string>; journeys: Schemas["Journey"][];
  spot?: Exact; placeName: string; hasMap: boolean; canGo: boolean;
}) {
  const router = useRouter();
  const { sharing, position, begin, stopIn } = useSharing();
  const isSharing = sharing.some((one) => one.groupId === groupId);
  const mine = journeys.find((one) => one.accountId === me)?.step;
  const isTravelling = mine === "JOURNEY_STEP_ON_THE_WAY";
  const nameOf = (accountId: string) => names[accountId] || "Unknown member";

  const [duration, setDuration] = useState<Duration>("SHARING_DURATION_ONE_HOUR");
  const go = useAction(async (api, { step, share }: { step: Step; share?: Duration }, key) => {
    let started: (() => void) | undefined;
    if (share) {
      const here = await currentPosition(); // Without it, there is nothing to share.
      const { session } = await unwrap(api.POST("/v1/groups/{groupId}/location/sessions", { params: { path: { groupId }, header: withKey(key) }, body: { duration: share, consent: true } }));
      started = () => { if (session) begin({ sessionId: session.sessionId, groupId, groupName, expireTime: session.expireTime ?? "" }, here); };
      started(); // Shown at once, also if the next request fails.
    }
    await unwrap(api.PUT("/v1/groups/{groupId}/events/{eventId}/journey", { params: { path: { groupId, eventId }, header: withKey(key) }, body: { step } }));
    // Whoever has arrived, or is not going, need not be followed any more.
    return step === "JOURNEY_STEP_ON_THE_WAY" || (await stopIn(groupId));
  });
  const set = (step: Step, share?: Duration) => void go.run({ step, share }, (isStopped) => {
    if (!isStopped) toast("Your location could not be stopped. Use “Stop sharing” above.");
    router.refresh();
  }, () => router.refresh());

  // Once for each journey. If it fails, the button is still there.
  const hasTried = useRef(false);
  const notice = useEffectEvent(() => {
    if (!canGo || !isTravelling || !isSharing || !spot || !position || hasTried.current || !isThere(position, spot)) return;
    hasTried.current = true;
    toast("You are there. Your location is no longer shared.");
    set("JOURNEY_STEP_ARRIVED");
  });
  useEffect(() => { if (!isTravelling) hasTried.current = false; }, [isTravelling]);
  useEffect(() => notice(), [position, isTravelling, isSharing]);

  const look = useEffectEvent(() => { if (document.visibilityState === "visible") router.refresh(); });
  useEffect(() => {
    const timer = setInterval(() => look(), LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, []);

  const travellers = journeys.filter((one) => one.step === "JOURNEY_STEP_ON_THE_WAY").map((one) => one.accountId);
  const live = useLive(groupId, canGo && travellers.length > 0);
  const near = new Map(live.people.map((one) => [one.accountId, one.position]));
  const travelling = travellers.join(" ");
  const places = useMemo<MapPlace[]>(() => [
    ...(spot ? [{ id: "meeting-point", accountId: "", kind: "pin" as const, text: placeName || "Meeting point", position: spot }] : []),
    ...live.people.filter((one) => one.position && travelling.split(" ").includes(one.accountId))
      .map((one) => ({ id: one.sessionId, accountId: one.accountId, kind: "person" as const, text: names[one.accountId] || "Unknown member", position: one.position! })),
  ], [spot, placeName, live.people, names, travelling]);

  return (
    <>
      <ErrorNotice error={go.error} messages={{ EVENT_NOT_OPEN: "This event was cancelled or is over.", JOURNEY_TOO_EARLY: "It is too early. The button works from 12 hours before the start." }} />
      {canGo && !mine && (
        <div className="mb-4">
          {isSharing ? <Button disabled={go.pending} onClick={() => set("JOURNEY_STEP_ON_THE_WAY")}>{go.pending ? "One moment…" : "I’m on my way"}</Button> : (
            <>
              <p className="mb-3 text-muted">
                Everybody in {groupName} sees where you are on the map until you arrive, and never longer than you choose here. It is sent while CircleUp is open on this device.
              </p>
              <SelectField name="shareFor" label="At most" value={duration} onChange={(event) => setDuration(event.target.value as Duration)}>
                <option value="SHARING_DURATION_FIFTEEN_MINUTES">15 minutes</option>
                <option value="SHARING_DURATION_ONE_HOUR">1 hour</option>
                <option value="SHARING_DURATION_FOUR_HOURS">4 hours</option>
              </SelectField>
              <div className="flex flex-wrap gap-3">
                <Button disabled={go.pending} onClick={() => set("JOURNEY_STEP_ON_THE_WAY", duration)}><Icon name="map" />{go.pending ? "One moment…" : "I’m on my way, share my location"}</Button>
                <Button variant="secondary" disabled={go.pending} onClick={() => set("JOURNEY_STEP_ON_THE_WAY")}>On my way, without the map</Button>
                <Button variant="secondary" disabled={go.pending} onClick={() => set("JOURNEY_STEP_ARRIVED")}>I’m already here</Button>
              </div>
            </>
          )}
        </div>
      )}
      {canGo && isTravelling && (
        <div className="mb-4">
          <p className="mb-3 text-muted">
            {isSharing ? "Your location is shared. That stops as soon as you arrive." : "Your location is not shared."}
            {isSharing && spot && " Within 150 metres of the meeting point, CircleUp notices that by itself while this page is open."}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button disabled={go.pending} onClick={() => set("JOURNEY_STEP_ARRIVED")}><Icon name="check" />{go.pending ? "One moment…" : "I’m here"}</Button>
            <Button variant="secondary" disabled={go.pending} onClick={() => set("JOURNEY_STEP_NONE")}>I’m not on my way</Button>
          </div>
        </div>
      )}
      {canGo && mine === "JOURNEY_STEP_ARRIVED" && (
        <p className="mb-4 flex flex-wrap items-center gap-3">
          <span>You are there. Have fun!</span>
          <Button variant="secondary" disabled={go.pending} onClick={() => set("JOURNEY_STEP_NONE")}>I’m not there yet</Button>
        </p>
      )}

      {journeys.length === 0 ? <p className="text-muted">Nobody is on the way yet.</p> : (
        <ul className="divide-y divide-line" aria-label="Who is on the way">
          {journeys.map(({ accountId, step, leaveTime, arriveTime }, index) => {
            const at = near.get(accountId);
            return (
              <li key={accountId} className="flex items-center gap-3 py-3">
                <Face name={nameOf(accountId)} />
                <div className="min-w-0">
                  <p className="font-medium break-words">{nameOf(accountId)}{step === "JOURNEY_STEP_ARRIVED" && index === 0 && journeys.length > 1 ? " 🏁" : ""}</p>
                  <p className="text-sm text-muted">
                    {step === "JOURNEY_STEP_ARRIVED" ? <>Arrived, <Time at={arriveTime} /></> : (
                      <>On the way{at && spot ? `, ${describeDistance(metersBetween(at, spot))}` : ""}. Left <Time at={leaveTime} /></>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {/* The first positions decide what the map shows, so it waits for them. */}
      {hasMap && canGo && travellers.length > 0 && live.status !== "connecting" && places.length > 0 && (
        <div className="day-map mt-4"><MapView ref={null} places={places} onShown={ignore} onCrowd={ignore} /></div>
      )}
    </>
  );
}
const ignore = () => undefined;
