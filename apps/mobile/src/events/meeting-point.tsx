import { useMemo, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { currentPosition } from "@/location";
import { type MapHandle, MapView } from "@/location/map-view";
import { formatPlace, type Place } from "@/location/places";
import { Button, ErrorNote, Text } from "@/ui/parts";
import { radius, useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import type { Exact } from "./circle-day";

/** Where everybody meets, chosen on the map. With it, the page of the event says who is near and who has arrived. */
export function MeetingPoint({ spot, onChange }: { spot?: Exact; onChange: (spot: Exact | undefined) => void }) {
  const colours = useColours();
  const map = useRef<MapHandle>(null);
  const height = Math.round(useWindowDimensions().height * 0.4);
  const [isOpen, setOpen] = useState(false);
  const places = useMemo<Place[]>(() => (spot ? [{ id: "meeting-point", accountId: "", kind: "pin", text: "Meeting point", position: spot }] : []), [spot]);
  const find = useAction(() => currentPosition());
  const choose = async () => {
    const middle = await map.current?.middle();
    if (middle) onChange({ latitude: middle.latitude ?? 0, longitude: middle.longitude ?? 0 });
  };
  return (
    <View style={{ gap: 12 }}>
      <Text kind="label">Meeting point on the map (optional)</Text>
      <Text kind="extra">With it, friends on the way see how far everybody still has to go, and CircleUp notices who has arrived.</Text>
      {spot && <Text accessibilityLiveRegion="polite">Chosen: {formatPlace(spot)}</Text>}
      {!isOpen ? (
        <>
          <Button kind="ordinary" icon="map" label={spot ? "Change on the map" : "Choose on the map"} onPress={() => setOpen(true)} />
          {spot && <Button kind="ordinary" label="Remove the meeting point" onPress={() => onChange(undefined)} />}
        </>
      ) : (
        <>
          <ErrorNote error={find.error} />
          <View style={{ borderWidth: 1, borderRadius: radius.card, borderColor: colours.line, backgroundColor: colours.surface, overflow: "hidden" }}>
            <MapView ref={map} places={places} height={height} onCrowd={() => undefined} />
            {/* What a press on the button chooses. */}
            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, height, alignItems: "center", justifyContent: "center" }}>
              <View style={{ position: "absolute", width: 32, height: 4, backgroundColor: "#b00020" }} />
              <View style={{ position: "absolute", width: 4, height: 32, backgroundColor: "#b00020" }} />
            </View>
          </View>
          <Button label="Meet at the cross" onPress={() => void choose()} />
          <Button kind="ordinary" label="Go to where I am" busyLabel="Finding your location" isBusy={find.isPending} onPress={() => void find.run(undefined, (here) => map.current?.show(here))} />
          <Button kind="ordinary" label="Close the map" onPress={() => setOpen(false)} />
        </>
      )}
    </View>
  );
}
