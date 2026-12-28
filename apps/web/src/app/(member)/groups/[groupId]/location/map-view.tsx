"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as LibreMap, Marker } from "maplibre-gl";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import type { Schemas } from "@/lib/api/client";
import { mapStyle } from "@/lib/map-style";
import { drawMarker, gather } from "./marker";

type Position = Schemas["Position"];
export interface MapPlace { id: string; accountId: string; kind: "pin" | "person"; text: string; position: Position }
export interface MapHandle { show: (position: Position) => void; middle: () => Position | undefined }

/** After a failure the map is loaded again by itself, a few times. */
const AGAIN = { afterMs: 8_000, times: 4 };
/** Faces closer than this cover each other. */
const FACE = 80;
const at = ({ latitude = 0, longitude = 0 }: Position): [number, number] => [longitude, latitude];

/** The parts of the map come through our own server, so the provider does not learn who looks at it. */
export function MapView({ ref, places, onShown, onCrowd }: {
  ref: Ref<MapHandle>; places: MapPlace[]; onShown: (isShown: boolean) => void;
  /** Pressed: the marker for several people. The list names them. */
  onCrowd: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const library = useRef<typeof import("maplibre-gl")>(undefined);
  const markers = useRef(new Map<string, Marker>());
  const hasView = useRef(false);
  /** What was shown before the map was loaded again. */
  const view = useRef<{ center: [number, number]; zoom: number }>({ center: [0, 20], zoom: 1 });
  const [map, setMap] = useState<LibreMap>();
  const [problem, setProblem] = useState<"none" | "parts" | "all">("none");
  const [zoom, setZoom] = useState(0);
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
        container: container.current!, style: mapStyle(window.location.origin), ...view.current, maxZoom: 18,
        attributionControl: false, // Always written out below the map instead.
        cooperativeGestures: true, // One finger scrolls the page.
        dragRotate: false, pitchWithRotate: false, touchPitch: false,
      });
      created.touchZoomRotate.disableRotation();
      created.on("error", () => { if (!isGone) setProblem("parts"); });
      created.on("zoomend", () => { if (!isGone) setZoom(created!.getZoom()); });
      setMap(created);
      onShown(true);
    }).catch(fail); // For example without WebGL.
    return () => {
      isGone = true;
      shown.clear();
      if (created) view.current = { center: created.getCenter().toArray(), zoom: created.getZoom() };
      created?.remove();
      setMap(undefined);
      onShown(false);
    };
  }, [attempt, onShown]);

  useEffect(() => {
    if (!map || !library.current) return;
    const { LngLatBounds, Marker } = library.current;
    if (!hasView.current && places.length) {
      hasView.current = true;
      const bounds = new LngLatBounds();
      for (const { position } of places) bounds.extend(at(position));
      map.fitBounds(bounds, { padding: 80, maxZoom: 15, animate: false });
    }
    const old = new Set(markers.current.keys());
    const people = places.filter((place) => place.kind === "person").map((place) => ({ place, ...map.project(at(place.position)) }));
    const groups = [...places.filter((place) => place.kind === "pin").map((place) => [place]), ...gather(people, FACE).map((near) => near.map(({ place }) => place))];
    for (const group of groups) {
      const [{ id, kind, position }] = group as [MapPlace];
      const key = `${id} ${group.length > 1}`;
      let marker = markers.current.get(key);
      if (!marker) {
        const element = document.createElement("div");
        element.className = `map-place map-${kind}`;
        element.setAttribute("aria-hidden", "true"); // The list says the same.
        if (group.length > 1) {
          element.classList.add("map-crowd");
          element.addEventListener("click", onCrowd);
        }
        marker = new Marker({ element, anchor: "top", offset: [0, kind === "pin" ? -22 : -36] }).setLngLat(at(position)).addTo(map);
        markers.current.set(key, marker);
      }
      drawMarker(marker.getElement(), group);
      marker.setLngLat(at(position));
      old.delete(key);
    }
    for (const key of old) {
      markers.current.get(key)!.remove();
      markers.current.delete(key);
    }
  }, [map, places, zoom, onCrowd]);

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

  useEffect(() => {
    if (problem !== "parts" || attempt >= AGAIN.times) return;
    const timer = setTimeout(() => {
      setProblem("none");
      setAttempt(attempt + 1);
    }, AGAIN.afterMs);
    return () => clearTimeout(timer);
  }, [problem, attempt]);

  function again() {
    setProblem("none");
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
        <div ref={container} className="map-canvas" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            <a href="https://openfreemap.org" className="inline-flex min-h-11 items-center underline">OpenFreeMap</a>{" "}
            <a href="https://www.openmaptiles.org/" className="inline-flex min-h-11 items-center underline">© OpenMapTiles</a>{" "}
            Data from <a href="https://www.openstreetmap.org/copyright" className="inline-flex min-h-11 items-center underline">OpenStreetMap</a>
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
