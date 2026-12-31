"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import type { Exact } from "@/lib/circle-day";
import { currentPosition, formatPlace } from "@/lib/device-position";
import { MapView, type MapHandle, type MapPlace } from "../location/map-view";

const ignore = () => undefined;

/** Where everybody meets, chosen on the map. With it, the page of the event says who is near and who has arrived. */
export function MeetingPoint({ spot, onChange }: { spot?: Exact; onChange: (spot: Exact | undefined) => void }) {
  const map = useRef<MapHandle>(null);
  const [isOpen, setOpen] = useState(false);
  const [isShown, setShown] = useState(false);
  const places = useMemo<MapPlace[]>(() => (spot ? [{ id: `${spot.latitude} ${spot.longitude}`, accountId: "", kind: "pin", text: "Meeting point", position: spot }] : []), [spot]);
  const find = useAction(async () => currentPosition());
  const choose = useCallback(() => {
    const middle = map.current?.middle();
    if (middle) onChange({ latitude: middle.latitude ?? 0, longitude: middle.longitude ?? 0 });
  }, [onChange]);
  return (
    <fieldset className="mb-4">
      <legend className="mb-1 font-medium">Meeting point on the map (optional)</legend>
      <p className="mb-2 text-sm text-muted">With it, friends on the way see how far everybody still has to go, and CircleUp notices who has arrived.</p>
      {spot && <p className="mb-2" role="status"><Icon name="flag" /> Chosen: {formatPlace(spot)}</p>}
      {!isOpen ? (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setOpen(true)}><Icon name="map" />{spot ? "Change on the map" : "Choose on the map"}</Button>
          {spot && <Button variant="secondary" onClick={() => onChange(undefined)}>Remove the meeting point</Button>}
        </div>
      ) : (
        <>
          <ErrorNotice error={find.error} />
          <div className="day-map has-cross"><MapView ref={map} places={places} onShown={setShown} onCrowd={ignore} /></div>
          <div className="flex flex-wrap gap-3">
            <Button disabled={!isShown} onClick={choose}>Meet at the cross</Button>
            <Button variant="secondary" disabled={!isShown || find.pending} onClick={() => void find.run(null, (here) => map.current?.show(here))}>{find.pending ? "Finding your location…" : "Go to where I am"}</Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>Close the map</Button>
          </div>
        </>
      )}
    </fieldset>
  );
}
