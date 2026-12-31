import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, useWindowDimensions, View } from "react-native";
import { api } from "@/auth";
import { config } from "@/config";
import { Choice } from "@/expenses/parts";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import type { ApiError } from "@/lib/api/errors";
import { arrival, currentPosition, sharing, stopIn, useSharing } from "@/location";
import { type MapHandle, MapView } from "@/location/map-view";
import { formatClock, type Place } from "@/location/places";
import { useLive } from "@/location/use-live";
import { Button, Card, ErrorNote, Face, Row, Text } from "@/ui/parts";
import { radius, useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import { describeDistance, type Exact, metersBetween } from "./circle-day";

type Duration = NonNullable<Schemas["StartSharingBody"]["duration"]>;
type Step = NonNullable<Schemas["SetJourneyBody"]["step"]>;
const DURATIONS: [Duration, string][] = [["SHARING_DURATION_FIFTEEN_MINUTES", "15 minutes"], ["SHARING_DURATION_ONE_HOUR", "1 hour"], ["SHARING_DURATION_FOUR_HOURS", "4 hours"]];

/** Who is on the way, who is near and who has arrived. */
export function OnTheWay({ title, groupId, groupName, eventId, me, nameOf, journeys, spot, placeName, canGo, reload }: {
  title: string; groupId: string; groupName: string; eventId: string; me: string; nameOf: (accountId: string) => string; journeys: Schemas["Journey"][];
  spot?: Exact; placeName: string; canGo: boolean; reload: () => Promise<void>;
}) {
  const colours = useColours();
  const { height } = useWindowDimensions();
  const map = useRef<MapHandle>(null);
  const state = useSharing();
  const shared = state.sharing.find((one) => one.groupId === groupId);
  const sessionId = shared && state.sending.has(shared.sessionId) ? shared.sessionId : undefined;
  const mine = journeys.find((one) => one.accountId === me)?.step;
  const isTravelling = canGo && mine === "JOURNEY_STEP_ON_THE_WAY";

  const [duration, setDuration] = useState<Duration>("SHARING_DURATION_ONE_HOUR");
  const go = useAction(async ({ step, share }: { step: Step; share?: Duration }, key) => {
    try {
      if (share) {
        const position = await currentPosition(); // Without it, there is nothing to share.
        const { session } = await unwrap(api.POST("/v1/groups/{groupId}/location/sessions", { params: { path: { groupId }, header: withKey(key) }, body: { duration: share, consent: true } }));
        // Shown at once, also if the next request fails.
        if (session) void sharing.begin({ sessionId: session.sessionId, groupId, groupName, expireTime: session.expireTime ?? "" }, position);
      }
      await unwrap(api.PUT("/v1/groups/{groupId}/events/{eventId}/journey", { params: { path: { groupId, eventId }, header: withKey(key) }, body: { step } }));
      if (step !== "JOURNEY_STEP_ON_THE_WAY") {
        arrival.forget();
        await stopIn(groupId);
      }
    } finally {
      await reload();
    }
  });
  const set = (step: Step, share?: Duration) => void go.run({ step, share });

  // The phone notices the arrival itself, also in the background, while it sends its position.
  const [latitude, longitude] = [spot?.latitude, spot?.longitude];
  useEffect(() => {
    if (isTravelling && sessionId && latitude !== undefined && longitude !== undefined) arrival.watch({ groupId, eventId, sessionId, spot: { latitude, longitude } });
  }, [isTravelling, sessionId, groupId, eventId, latitude, longitude]);

  const travellers = journeys.filter((one) => one.step === "JOURNEY_STEP_ON_THE_WAY").map((one) => one.accountId);
  const live = useLive(groupId, canGo && travellers.length > 0);
  const travelling = travellers.join(" ");
  const near = new Map(live.people.map((one) => [one.accountId, one.position]));
  const places = useMemo<Place[]>(() => [
    ...(latitude !== undefined && longitude !== undefined ? [{ id: "meeting-point", accountId: "", kind: "pin" as const, text: placeName || "Meeting point", position: { latitude, longitude } }] : []),
    ...live.people.filter((one) => one.position && travelling.split(" ").includes(one.accountId))
      .map((one) => ({ id: one.sessionId, accountId: one.accountId, kind: "person" as const, text: nameOf(one.accountId), position: one.position! })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `nameOf` is new each time, and names hardly change.
  ], [latitude, longitude, placeName, live.people, travelling]);

  return (
    <Card>
      <Text kind="heading">{title}</Text>
      <ErrorNote error={go.error} messages={{ EVENT_NOT_OPEN: "This event was cancelled or is over.", JOURNEY_TOO_EARLY: "It is too early. The button works from 12 hours before the start." }} />
      {(go.error as ApiError | undefined)?.reason === "DEVICE_DENIED" && <Button kind="ordinary" label="Open the phone's settings" onPress={() => void Linking.openSettings()} />}
      {canGo && !mine && (shared ? <Button label="I’m on my way" busyLabel="One moment" isBusy={go.isPending} onPress={() => set("JOURNEY_STEP_ON_THE_WAY")} /> : (
        <>
          <Text kind="extra">
            Everybody in {groupName} sees where you are on the map until you arrive, and never longer than you choose here. It also goes on with the screen off. A notification shows that.
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Share at most">
            <Text kind="label">Share at most</Text>
            {DURATIONS.map(([value, label]) => <Choice key={value} isOne label={label} isChosen={duration === value} onPress={() => setDuration(value)} />)}
          </View>
          <Button label="I’m on my way, share my location" icon="map" busyLabel="Finding your location" isBusy={go.isPending} onPress={() => set("JOURNEY_STEP_ON_THE_WAY", duration)} />
          <Button kind="ordinary" label="On my way, without the map" isDisabled={go.isPending} onPress={() => set("JOURNEY_STEP_ON_THE_WAY")} />
          <Button kind="ordinary" label="I’m already here" isDisabled={go.isPending} onPress={() => set("JOURNEY_STEP_ARRIVED")} />
        </>
      ))}
      {isTravelling && (
        <>
          <Text kind="extra">
            {shared ? "Your location is shared. That stops as soon as you arrive." : "Your location is not shared."}
            {sessionId && spot ? " Within 150 metres of the meeting point, CircleUp notices that by itself." : ""}
          </Text>
          <Button label="I’m here" icon="check" busyLabel="One moment" isBusy={go.isPending} onPress={() => set("JOURNEY_STEP_ARRIVED")} />
          <Button kind="ordinary" label="I’m not on my way" isDisabled={go.isPending} onPress={() => set("JOURNEY_STEP_NONE")} />
        </>
      )}
      {canGo && mine === "JOURNEY_STEP_ARRIVED" && (
        <>
          <Text>You are there. Have fun!</Text>
          <Button kind="ordinary" label="I’m not there yet" isDisabled={go.isPending} onPress={() => set("JOURNEY_STEP_NONE")} />
        </>
      )}

      {journeys.length === 0 && <Text kind="extra">Nobody is on the way yet.</Text>}
      {journeys.map(({ accountId, step, leaveTime, arriveTime }, index) => {
        const at = near.get(accountId);
        const isIn = step === "JOURNEY_STEP_ARRIVED";
        return (
          <Row
            key={accountId} title={`${nameOf(accountId)}${isIn && index === 0 && journeys.length > 1 ? " 🏁" : ""}`} face={<Face accountId={accountId} name={nameOf(accountId)} />}
            extra={isIn ? `Arrived at ${formatClock(arriveTime)}` : `On the way${at && spot ? `, ${describeDistance(metersBetween(at, spot))}` : ""}. Left at ${formatClock(leaveTime)}`}
            onPress={at && config.mapOrigin && !isIn ? () => map.current?.show(at) : undefined}
          />
        );
      })}
      {/* The first positions decide what the map shows, so it waits for them. */}
      {!!config.mapOrigin && canGo && travellers.length > 0 && live.status !== "connecting" && places.length > 0 && (
        <View style={{ borderWidth: 1, borderRadius: radius.card, borderColor: colours.line, backgroundColor: colours.surface, overflow: "hidden" }}>
          <MapView ref={map} places={places} height={Math.round(height * 0.36)} onCrowd={() => undefined} />
        </View>
      )}
    </Card>
  );
}
