import type { StyleSpecification } from "maplibre-gl";

/** The most detailed tiles that the provider has. Closer in, the map enlarges them. */
export const MAXIMUM_ZOOM = 14;
export const FONT = "Noto Sans Regular";

const name = ["coalesce", ["get", "name:latin"], ["get", "name"]] as const;
const isA = (...classes: string[]) => ["in", ["get", "class"], ["literal", classes]] as const;

/** A quiet map of our own, so that positions stand out. The names of its layers are those of the OpenMapTiles schema. */
export function mapStyle(origin: string): StyleSpecification {
  const fill = (id: string, layer: string, color: string, filter?: unknown) => ({
    id, type: "fill", source: "map", "source-layer": layer, ...(filter ? { filter } : {}), paint: { "fill-color": color },
  });
  const line = (id: string, layer: string, color: string, width: unknown, filter?: unknown, minzoom = 0) => ({
    id, type: "line", source: "map", "source-layer": layer, minzoom, ...(filter ? { filter } : {}), paint: { "line-color": color, "line-width": width },
  });
  const label = (id: string, layer: string, size: number, minzoom: number, filter?: unknown, along = false) => ({
    id, type: "symbol", source: "map", "source-layer": layer, minzoom, ...(filter ? { filter } : {}),
    layout: { "text-field": name, "text-font": [FONT], "text-size": size, "text-max-width": 8, ...(along && { "symbol-placement": "line" }) },
    paint: { "text-color": "#44525f", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
  });
  const grow = (from: number, to: number) => ["interpolate", ["exponential", 1.5], ["zoom"], 6, from, 18, to];
  return {
    version: 8,
    glyphs: `${origin}/api/map/fonts/{fontstack}/{range}`,
    sources: { map: { type: "vector", tiles: [`${origin}/api/map/tiles/{z}/{x}/{y}`], minzoom: 0, maxzoom: MAXIMUM_ZOOM } },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": "#f4f3ef" } },
      fill("green", "landcover", "#dfead6", isA("wood", "grass")),
      fill("park", "park", "#d5e8cc"),
      fill("water", "water", "#b9d7e6"),
      line("river", "waterway", "#b9d7e6", grow(0.5, 6)),
      line("path", "transportation", "#ddd5c8", grow(0.2, 3), isA("path", "track"), 13),
      line("street", "transportation", "#ffffff", grow(0.3, 14), isA("minor", "service", "tertiary"), 11),
      line("road", "transportation", "#fbe3b0", grow(0.6, 20), isA("secondary", "primary", "trunk", "motorway")),
      line("railway", "transportation", "#c3c3c3", grow(0.3, 2), isA("rail", "transit"), 10),
      { ...fill("building", "building", "#e4ddd2"), minzoom: 13 },
      line("border", "boundary", "#a9a3b8", 1, ["<=", ["get", "admin_level"], 4]),
      label("street-name", "transportation_name", 11, 14, undefined, true),
      label("village-name", "place", 11, 10, isA("village", "suburb", "hamlet", "neighbourhood")),
      label("city-name", "place", 13, 4, isA("city", "town")),
      label("country-name", "place", 13, 1, isA("country")),
    ],
  } as unknown as StyleSpecification;
}
