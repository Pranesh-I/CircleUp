"use client";

import { useRef, useState } from "react";
import { Card, Notice } from "@/components/ui";
import type { Schemas } from "@/lib/api/client";
import { MapView, type MapHandle, type MapPlace } from "./map-view";
import { PinList } from "./pin-list";

/** The map, and the same in words for everybody who cannot see or load it. */
export function Places({ groupId, me, names, pins, hasMap, isActive }: {
  groupId: string; me: string; names: Record<string, string>; pins: Schemas["Pin"][]; hasMap: boolean; isActive: boolean;
}) {
  const map = useRef<MapHandle>(null);
  const [isMapShown, setMapShown] = useState(false);
  const nameOf = (accountId: string) => names[accountId] || "Unknown member";
  const places: MapPlace[] = pins.flatMap(({ pinId, accountId, label, position }) => (position
    ? [{ id: pinId, kind: "pin" as const, text: label || `Pin of ${nameOf(accountId)}`, position }] : []));
  const show = isMapShown ? (position: Schemas["Position"]) => map.current?.show(position) : undefined;

  return (
    <>
      {!isActive && <Notice>Pins can be added while the group is active.</Notice>}
      {hasMap ? <MapView ref={map} places={places} onShown={setMapShown} /> : <Notice>There is no map here at the moment. The list shows everything.</Notice>}
      <Card title="Pins">
        <PinList groupId={groupId} me={me} nameOf={nameOf} pins={pins} canAdd={isActive} show={show} middle={isMapShown ? () => map.current?.middle() : undefined} />
      </Card>
    </>
  );
}
