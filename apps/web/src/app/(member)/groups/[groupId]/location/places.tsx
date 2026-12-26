"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Card, Notice } from "@/components/ui";
import type { Schemas } from "@/lib/api/client";
import { MapView, type MapHandle, type MapPlace } from "./map-view";
import { People } from "./people";
import { PinList } from "./pin-list";
import { ShareForm } from "./share-form";
import { useLive } from "./use-live";

/** The map, and the same in words for everybody who cannot see or load it. */
export function Places({ groupId, groupName, me, names, pins, hasMap, isActive }: {
  groupId: string; groupName: string; me: string; names: Record<string, string>; pins: Schemas["Pin"][]; hasMap: boolean; isActive: boolean;
}) {
  const map = useRef<MapHandle>(null);
  const list = useRef<HTMLDivElement>(null);
  const showList = useCallback(() => list.current?.scrollIntoView({ block: "nearest" }), []);
  const [isMapShown, setMapShown] = useState(false);
  const nameOf = (accountId: string) => names[accountId] || "Unknown member";
  const live = useLive(groupId, isActive);
  const places = useMemo<MapPlace[]>(() => [
    ...pins.map((p) => ({ id: p.pinId, accountId: p.accountId, kind: "pin" as const, text: p.label || `Pin of ${names[p.accountId] || "unknown member"}`, position: p.position! })),
    ...live.people.map((p) => ({ id: p.sessionId, accountId: p.accountId, kind: "person" as const, text: names[p.accountId] || "Unknown member", position: p.position! })),
  ].filter((place) => place.position), [pins, live.people, names]);
  const show = isMapShown ? (position: Schemas["Position"]) => map.current?.show(position) : undefined;

  return (
    <>
      {!isActive && <Notice>Pins can be added, and locations shared, while the group is active.</Notice>}
      <div className="map-page">
      {hasMap ? <MapView ref={map} places={places} onShown={setMapShown} onCrowd={showList} /> : <Notice>There is no map here at the moment. The list shows everything.</Notice>}
      <div className="map-panel">
      {isActive && (
        <>
          <div ref={list}><Card title="Live"><People live={live} nameOf={nameOf} show={show} /></Card></div>
          <Card title="Share your location"><ShareForm groupId={groupId} groupName={groupName} /></Card>
        </>
      )}
      <Card title="Pins">
        <PinList groupId={groupId} me={me} nameOf={nameOf} pins={pins} canAdd={isActive} show={show} middle={isMapShown ? () => map.current?.middle() : undefined} />
      </Card>
      </div>
      </div>
    </>
  );
}
