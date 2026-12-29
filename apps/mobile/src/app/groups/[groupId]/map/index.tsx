import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { type ScrollView, useWindowDimensions, View } from "react-native";
import { api } from "@/auth";
import { config } from "@/config";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { allMembers, loadNames, UNKNOWN } from "@/lib/people";
import { useHeaderSize } from "@/groups/frame";
import { useSharing } from "@/location";
import type { LiveState } from "@/location/live-feed";
import { type MapHandle, MapView } from "@/location/map-view";
import { ago, formatClock, formatPlace, type Place, type Position } from "@/location/places";
import { useLive } from "@/location/use-live";
import { ConfirmButton } from "@/ui/forms";
import { Button, Card, Empty, ErrorNote, Face, Loading, Note, Page, Row, Text } from "@/ui/parts";
import { radius, useColours } from "@/ui/theme";
import { useData } from "@/ui/use-data";

const CLOSED: Record<string, string> = {
  FEATURE_DISABLED: "The map is switched off for this group.",
  GROUP_NOT_ACTIVE: "The map of this group cannot be opened in its current state.",
  AGE_NOT_ELIGIBLE: "You do not meet the age requirement for the map of this group.",
};
/** Pins change rarely. Positions come much more often, in their own way. */
const PINS_EVERY_MS = 20_000;

/** M9: the map, and below it the same in words. */
export default function GroupMap() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const path = { groupId };
  const router = useRouter();
  const colours = useColours();
  const { height } = useWindowDimensions();
  const map = useRef<MapHandle>(null);
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const above = useHeaderSize();
  const tops = useRef({ map: 0, list: 0 });
  const goTo = (part: "map" | "list") => list.current?.scrollTo({ y: above + tops.current[part] - 12 });
  const isSharing = useSharing().sharing.some((one) => one.groupId === groupId);
  const page = useData(groupId, async () => {
    const [{ account }, { group }, members] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path } })), allMembers(api, groupId)]);
    if (!account || !group) throw new ApiError(404, "NOT_FOUND", "");
    const names = await loadNames(api, members.map((one) => one.accountId));
    return { me: account.accountId, isActive: group.status === "GROUP_STATUS_ACTIVE", names: { ...names, [account.accountId]: `${account.displayName} (you)` } as Record<string, string> };
  });
  const pins = useData(`${groupId} pins`, async () => (await unwrap(api.GET("/v1/groups/{groupId}/location/pins", { params: { path } }))).pins, PINS_EVERY_MS);
  const closed = CLOSED[(pins.error as ApiError | undefined)?.reason ?? ""];
  const live = useLive(groupId, !!page.data?.isActive && !closed);
  const names = page.data?.names;
  const nameOf = (accountId: string) => names?.[accountId] ?? UNKNOWN;
  const places = useMemo<Place[]>(() => [
    ...(pins.data ?? []).map((one) => ({ id: one.pinId, accountId: one.accountId, kind: "pin" as const, text: one.label || `Pin of ${names?.[one.accountId] ?? "unknown member"}`, position: one.position! })),
    ...live.people.map((one) => ({ id: one.sessionId, accountId: one.accountId, kind: "person" as const, text: names?.[one.accountId] ?? UNKNOWN, position: one.position! })),
  ].filter((place) => place.position), [pins.data, live.people, names]);

  if (closed) return <Page section="map"><Note>{closed}</Note></Page>;
  if (!page.data || !pins.data) {
    const error = page.error ?? pins.error;
    return <Page section="map"><ErrorNote error={error} />{!error && <Loading />}</Page>;
  }
  const { me, isActive } = page.data;
  const hasMap = !!config.mapOrigin;
  const show = hasMap ? (position: Position) => { goTo("map"); map.current?.show(position); } : undefined;
  const addPin = async () => {
    const middle = await map.current?.middle();
    router.push({ pathname: "/groups/[groupId]/map/pin", params: { groupId, ...(middle && { latitude: String(middle.latitude), longitude: String(middle.longitude) }) } });
  };
  return (
    <Page section="map" ref={list}>
      <ErrorNote error={page.error ?? pins.error} />
      {hasMap ? (
        <View onLayout={(event) => { tops.current.map = event.nativeEvent.layout.y; }} style={{ borderWidth: 1, borderRadius: radius.card, borderColor: colours.line, backgroundColor: colours.surface, overflow: "hidden" }}>
          <MapView ref={map} places={places} height={Math.round(height * 0.42)} onCrowd={() => goTo("list")} />
        </View>
      ) : <Note>There is no map here at the moment. The list shows everything.</Note>}
      <View onLayout={(event) => { tops.current.list = event.nativeEvent.layout.y; }}>
        {isActive ? (
          <Card>
            <Text kind="heading">Live</Text>
            <People live={live} nameOf={nameOf} show={show} />
            {isSharing ? <Text kind="extra">You share with this group. You can stop at the bottom of every page.</Text>
              : <Button label="Share my location" onPress={() => router.push({ pathname: "/groups/[groupId]/map/share", params: { groupId } })} />}
          </Card>
        ) : <Note>Pins can be added, and locations shared, while the group is active.</Note>}
      </View>
      <Card>
        <Text kind="heading">Pins</Text>
        {pins.data.length === 0 && <Empty icon="map">There are no pins.</Empty>}
        {pins.data.map((pin) => <PinRow key={pin.pinId} pin={pin} name={nameOf(pin.accountId)} isMine={pin.accountId === me} show={show} onGone={() => void pins.reload()} />)}
        {isActive && <Button kind="ordinary" label="Add a pin" icon="add" onPress={() => void addPin()} />}
      </Card>
    </Page>
  );
}

function People({ live, nameOf, show }: { live: LiveState; nameOf: (accountId: string) => string; show?: (position: Position) => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  if (live.status === "ended") return <ErrorNote error={live.error} />;
  if (live.status === "connecting") return <Loading label={live.error ? "The connection was lost. Trying again" : "Loading the live positions"} />;
  if (!live.people.length) return <Text kind="extra">Nobody shares their location now.</Text>;
  return live.people.map(({ sessionId, accountId, position, expireTime }) => (
    <Row
      key={sessionId} title={nameOf(accountId)} face={<Face accountId={accountId} name={nameOf(accountId)} />}
      extra={[`Updated ${ago(position?.captureTime, now)}. Shares until ${formatClock(expireTime)}.`, position && `${formatPlace(position)}${position.accuracyMeters ? `, within ${Math.ceil(position.accuracyMeters)} m` : ""}`].filter(Boolean).join("\n")}
      onPress={show && position ? () => show(position) : undefined}
    />
  ));
}

function PinRow({ pin, name, isMine, show, onGone }: { pin: Schemas["Pin"]; name: string; isMine: boolean; show?: (position: Position) => void; onGone: () => void }) {
  const { pinId, groupId, label, position, expireTime } = pin;
  const title = label || "Pin without a label";
  return (
    <View style={{ gap: 8 }}>
      <Row title={title} extra={`${name}, until ${formatClock(expireTime)}${position ? `\n${formatPlace(position)}` : ""}`} onPress={show && position ? () => show(position) : undefined} />
      {isMine && (
        <ConfirmButton
          label={`Delete ${title}`} title={`Delete "${title}"?`} explanation="Nobody in the group will see it any more." confirm="Delete pin" confirming="Deleting"
          perform={(key) => unwrap(api.DELETE("/v1/groups/{groupId}/location/pins/{pinId}", { params: { path: { groupId, pinId }, header: withKey(key) } })).catch((failure: unknown) => {
            if (failure instanceof ApiError && failure.reason === "NOT_FOUND") return; // Already gone.
            throw failure;
          })}
          onDone={onGone}
        />
      )}
    </View>
  );
}
