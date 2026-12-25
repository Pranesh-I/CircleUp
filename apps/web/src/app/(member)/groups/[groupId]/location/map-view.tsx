"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as LibreMap, Marker } from "maplibre-gl";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import type { Schemas } from "@/lib/api/client";
import { mapStyle } from "@/lib/map-style";

type Position = Schemas["Position"];
export interface MapPlace { id: string; kind: "pin" | "person"; text: string; position: Position }
export interface MapHandle { show: (position: Position) => void; middle: () => Position | undefined }

const at = ({ latitude = 0, longitude = 0 }: Position): [number, number] => [longitude, latitude];

/** The parts of the map come through our own server, so the provider does not learn who looks at it. */
export function MapView({ ref, places, onShown }: { ref: Ref<MapHandle>; places: MapPlace[]; onShown: (isShown: boolean) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const library = useRef<typeof import("maplibre-gl")>(undefined);
  const markers = useRef(new Map<string, Marker>());
  const hasView = useRef(false);
  const [map, setMap] = useState<LibreMap>();
  const [problem, setProblem] = useState<"none" | "parts" | "all">("none");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isGone = false;
    let created: LibreMap | undefined;
    const shown = markers.current;
    const fail = () => { if (!isGone) { setProblem("all"); onShown(false); } };
    import("maplibre-gl").then((maplibre) => {
      if (isGone) return;
      library.current = maplibre;
      maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
      created = new maplibre.Map({
        container: container.current!, style: mapStyle(window.location.origin), center: [0, 20], zoom: 1, maxZoom: 18,
        attributionControl: false, // Always written out below the map instead.
        cooperativeGestures: true, // One finger scrolls the page.
        dragRotate: false, pitchWithRotate: false, touchPitch: false,
      });
      created.touchZoomRotate.disableRotation();
      created.on("error", () => { if (!isGone) setProblem("parts"); });
      setMap(created);
      onShown(true);
    }).catch(fail); // For example without WebGL.
    return () => {
      isGone = true;
      shown.clear();
      created?.remove();
      setMap(undefined);
      onShown(false);
    };
  }, [attempt, onShown]);

  useEffect(() => {
    if (!map || !library.current) return;
    const { LngLatBounds, Marker } = library.current;
    const old = new Set(markers.current.keys());
    for (const { id, kind, text, position } of places) {
      let marker = markers.current.get(id);
      if (!marker) {
        const element = document.createElement("div");
        element.className = `map-place map-${kind}`;
        element.setAttribute("aria-hidden", "true"); // The list says the same.
        marker = new Marker({ element, anchor: "bottom" }).setLngLat(at(position)).addTo(map);
        markers.current.set(id, marker);
      }
      marker.getElement().textContent = text;
      marker.setLngLat(at(position));
      old.delete(id);
    }
    for (const id of old) {
      markers.current.get(id)!.remove();
      markers.current.delete(id);
    }
    if (!hasView.current && places.length) {
      hasView.current = true;
      const bounds = new LngLatBounds();
      for (const { position } of places) bounds.extend(at(position));
      map.fitBounds(bounds, { padding: 60, maxZoom: 15, animate: false });
    }
  }, [map, places]);

  useImperativeHandle(ref, () => ({
    show(position) {
      map?.jumpTo({ center: at(position), zoom: Math.max(map.getZoom(), 15) });
      section.current?.scrollIntoView({ block: "nearest" });
    },
    middle() {
      const center = map?.getCenter().wrap();
      return center && { latitude: center.lat, longitude: center.lng, accuracyMeters: 0, captureTime: new Date().toISOString() };
    },
  }), [map]);

  function again() {
    setProblem("none");
    hasView.current = false;
    setAttempt((count) => count + 1);
  }

  return (
    <section ref={section} aria-label="Map" className="mb-6">
      {problem !== "none" && (
        <Notice>
          {problem === "all" ? "The map cannot be shown. The list has everything." : "Parts of the map are unavailable. The list has everything."}{" "}
          <button type="button" onClick={again} className="min-h-11 underline">Load the map again</button>
        </Notice>
      )}
      <div hidden={problem === "all"}>
        <div ref={container} className="h-80 rounded-lg border border-line bg-tint sm:h-112" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            <a href="https://openfreemap.org" className="underline">OpenFreeMap</a>{" "}
            <a href="https://www.openmaptiles.org/" className="underline">© OpenMapTiles</a>{" "}
            Data from <a href="https://www.openstreetmap.org/copyright" className="underline">OpenStreetMap</a>
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" aria-label="Zoom in" disabled={!map} onClick={() => map?.zoomIn()}>+</Button>
            <Button variant="secondary" aria-label="Zoom out" disabled={!map} onClick={() => map?.zoomOut()}>−</Button>
          </div>
        </div>
      </div>
    </section>
  );
}
