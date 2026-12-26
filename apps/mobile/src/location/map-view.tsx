import { Camera, type CameraRef, Map, type MapRef, Marker } from "@maplibre/maplibre-react-native";
import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { config } from "@/config";
import { Button, Face, Note, Text } from "@/ui/parts";
import { EDGE, light, useColours } from "@/ui/theme";
import { mapStyle } from "./map-style";
import { at, CLOSE_ZOOM, gather, type Place, type Position, viewOf } from "./places";

export interface MapHandle { show: (position: Position) => void; middle: () => Promise<Position | undefined> }

const STYLE = mapStyle(config.mapOrigin);
const CREDITS = [["OpenFreeMap", "https://openfreemap.org"], ["© OpenMapTiles", "https://www.openmaptiles.org/"], ["Data from OpenStreetMap", "https://www.openstreetmap.org/copyright"]] as const;
const LABEL = 30;

/** Large faces and pins. The list below the map says the same, so a screen reader skips what stands on it. */
export function MapView({ ref, places, height, onCrowd }: { ref: Ref<MapHandle>; places: Place[]; height: number; onCrowd: () => void }) {
  const colours = useColours();
  const map = useRef<MapRef>(null);
  const camera = useRef<CameraRef>(null);
  const hasView = useRef(false);
  const [isReady, setReady] = useState(false);
  const [hasFailed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const view = useMemo(() => viewOf(places), [places]);

  useEffect(() => {
    if (!isReady || !view || hasView.current) return;
    hasView.current = true;
    if ("center" in view) camera.current?.jumpTo(view);
    else camera.current?.fitBounds(view.bounds, { padding: { top: 60, right: 60, bottom: 60, left: 60 }, duration: 0 });
  }, [isReady, view]);

  useImperativeHandle(ref, () => ({
    show: (position) => camera.current?.easeTo({ center: at(position), zoom: Math.max(zoom, CLOSE_ZOOM), duration: 300 }),
    middle: async () => {
      const center = await map.current?.getCenter().catch(() => undefined);
      return center && { latitude: center[1], longitude: ((center[0] + 540) % 360) - 180, accuracyMeters: 0, captureTime: new Date().toISOString() };
    },
  }), [zoom]);

  const pins = places.filter((place) => place.kind === "pin");
  const crowds = useMemo(() => gather(places.filter((place) => place.kind === "person"), zoom), [places, zoom]);
  return (
    <View>
      {hasFailed && <View style={{ padding: EDGE }}><Note tone="warn">The map cannot be shown now. The list has everything.</Note></View>}
      <View style={{ height: hasFailed ? 0 : height, overflow: "hidden" }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Map
          ref={map} mapStyle={STYLE} style={{ flex: 1 }} androidView="texture" attribution={false} logo={false} compass={false} touchRotate={false} touchPitch={false}
          onDidFinishLoadingMap={() => { setReady(true); setFailed(false); }} onDidFailLoadingMap={() => setFailed(true)} onRegionDidChange={(event) => setZoom(event.nativeEvent.zoom)}
        >
          <Camera ref={camera} maxZoom={18} initialViewState={{ center: [0, 20], zoom: 1 }} />
          {pins.map(({ id, text, position }) => (
            <Marker key={id} id={id} lngLat={at(position)}><Spot label={text}><View style={[styles.pin, { borderColor: colours.accent }]}><Text kind="label" tone="accent">⚑</Text></View></Spot></Marker>
          ))}
          {crowds.map((people) => {
            const [first] = people as [Place];
            const isCrowd = people.length > 1;
            return (
              <Marker key={`${first.id} ${isCrowd}`} id={`${first.id} ${isCrowd}`} lngLat={at(first.position)}>
                <Spot label={isCrowd ? `${people.length} people` : first.text} onPress={isCrowd ? onCrowd : undefined}>
                  <View style={[styles.ring, { borderColor: colours.accent }]}>
                    {isCrowd ? <View style={[styles.crowd, { backgroundColor: colours.tint }]}><Text kind="title" style={{ color: light.ink }}>{people.length}</Text></View> : <Face accountId={first.accountId} name={first.text} size={72} />}
                  </View>
                </Spot>
              </Marker>
            );
          })}
        </Map>
        <View style={{ position: "absolute", right: 10, bottom: 10, gap: 8 }}>
          <Button kind="ordinary" label="+" onPress={() => camera.current?.zoomTo(Math.min(18, zoom + 1), { duration: 200 })} />
          <Button kind="ordinary" label="−" onPress={() => camera.current?.zoomTo(Math.max(0, zoom - 1), { duration: 200 })} />
        </View>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, paddingHorizontal: EDGE }}>
        {CREDITS.map(([name, address]) => (
          <Pressable key={name} accessibilityRole="link" hitSlop={{ top: 8, bottom: 8 }} onPress={() => void Linking.openURL(address)} style={{ minHeight: 32, justifyContent: "center" }}>
            <Text kind="extra" style={{ fontSize: 14, lineHeight: 20, textDecorationLine: "underline" }}>{name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** The middle of the face or pin is the place, so what is below it is balanced by the same room above. */
function Spot({ label, onPress, children }: { label: string; onPress?: () => void; children: React.ReactNode }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} pointerEvents={onPress ? "auto" : "none"} style={{ alignItems: "center", maxWidth: 160 }}>
      <View style={{ height: LABEL }} />
      {children}
      <View style={{ height: LABEL, justifyContent: "flex-end" }}>
        <Text kind="label" numberOfLines={1} allowFontScaling={false} style={styles.label}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ring: { borderRadius: 45, borderWidth: 4, backgroundColor: light.surface, padding: 4 },
  crowd: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  pin: { width: 44, height: 44, borderRadius: 8, borderWidth: 2, backgroundColor: light.surface, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 15, lineHeight: 22, color: light.ink, backgroundColor: light.surface, borderWidth: 1, borderColor: light.line, borderRadius: 6, paddingHorizontal: 8, overflow: "hidden" },
});
