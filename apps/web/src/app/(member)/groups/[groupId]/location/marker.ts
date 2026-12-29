import { ICONS } from "@/components/icon";
import { ownColour } from "@/lib/colours";
import { initialsOf } from "@/lib/face";
import type { MapPlace } from "./map-view";

/** What stands on the map. MapLibre moves the element itself, so React does not draw it. */
export function drawMarker(element: HTMLElement, members: MapPlace[]): void {
  const [{ kind, text, accountId }] = members as [MapPlace];
  const symbol = document.createElement("span");
  let label = text;
  if (kind === "pin") {
    symbol.className = "pin";
    symbol.append(drawIcon("flag"));
  } else if (members.length > 1) {
    symbol.className = "face";
    symbol.textContent = String(members.length);
    label = `${members.length} people`;
  } else {
    const initials = initialsOf(text);
    symbol.className = `face colour-${ownColour(accountId)}`;
    symbol.append(initials || drawIcon("person"));
  }
  const name = document.createElement("span");
  name.className = "map-label";
  name.textContent = label;
  element.replaceChildren(symbol, name);
}

function drawIcon(name: keyof typeof ICONS): SVGElement {
  const [svg, path] = ["svg", "path"].map((tag) => document.createElementNS("http://www.w3.org/2000/svg", tag)) as [SVGElement, SVGElement];
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", width: "24", height: "24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })) svg.setAttribute(key, value);
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

/** Puts together what would cover each other. The first of a group decides, so that the result does not depend on chance. */
export function gather<T extends { x: number; y: number }>(points: T[], distance: number): T[][] {
  const groups: T[][] = [];
  for (const point of points) {
    const near = groups.find(([first]) => Math.hypot(first!.x - point.x, first!.y - point.y) < distance);
    if (near) near.push(point);
    else groups.push([point]);
  }
  return groups;
}
