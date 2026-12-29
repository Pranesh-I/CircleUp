import { createContext, useContext } from "react";
import { useSettings } from "@/settings";
import { type ColourName, type GroupColour, groupColours, neutral, status } from "./colours";

/** What the parts use. Outside a group everything is black and grey, so that the colours of the groups stand out. */
export const light = {
  page: neutral.pageBackground, surface: neutral.surface, side: neutral.neutralTint, ink: neutral.ink, muted: neutral.mutedText, line: neutral.softLine, field: neutral.controlBorder,
  /** Links, icons, focus and marks. */
  accent: neutral.ink,
  /** The main button and what is chosen, with the text on it. */
  fill: neutral.ink, onFill: neutral.surface,
  tint: neutral.neutralTint, warn: status.chipAmberText, warnTint: status.chipAmber, danger: status.dangerText, dangerTint: status.chipRed,
};
export type Colours = typeof light;
/** docs/design/dark-and-motion.md */
export const dark: Colours = {
  page: "#111017", surface: "#1c1b25", side: "#2b2939", ink: "#f2f1f8", muted: "#b3b0c6", line: "#353342", field: "#8a87a0", accent: "#f2f1f8", fill: "#f2f1f8", onFill: "#1c1b25",
  tint: "#2b2939", warn: "#ffd98a", warnTint: "#3f3216", danger: "#ff93a3", dangerTint: "#45202b",
};

const mix = (one: string, share: number, other: string) => `#${[1, 3, 5].map((at) => {
  const [a, b] = [one, other].map((hex) => parseInt(hex.slice(at, at + 2), 16));
  return Math.round(a! * share + b! * (1 - share)).toString(16).padStart(2, "0");
}).join("")}`;
/** The main colour stays. What is made from it turns around: `deep` is for text and lines, so it is light on a dark page. */
export function groupColour(name: ColourName, isDark: boolean): GroupColour {
  const { main, onMain, ...rest } = groupColours[name];
  return isDark ? { main, onMain, deep: mix(main, 0.55, "#ffffff"), pageTint: mix(main, 0.07, "#111017"), softTint: mix(main, 0.2, "#1c1b25"), line: mix(main, 0.26, "#2c2a38") } : { main, onMain, ...rest };
}

export function coloursOf(name: ColourName | undefined, isDark = false): Colours {
  const base = isDark ? dark : light;
  if (!name) return base;
  const { main, onMain, deep, pageTint, softTint, line } = groupColour(name, isDark);
  return { ...base, page: pageTint, side: softTint, line, accent: deep, fill: main, onFill: onMain, tint: softTint };
}
/** Everything inside a group has its colour. */
export const GroupColourContext = createContext<ColourName | undefined>(undefined);
export const useIsDark = () => useSettings().isDark;
export const useColours = () => coloursOf(useContext(GroupColourContext), useIsDark());
/** The same outside a group, for example for the bar below every page. */
export const usePlainColours = () => coloursOf(undefined, useIsDark());

export const font = "Inter";
/** Headings, names of groups, initials and large amounts. */
export const display = "Baloo 2";
export const radius = { control: 10, card: 14, groupRow: 18, pill: 22, sheetTop: 28 };
/** The edge of a page on a phone. */
export const EDGE = 16;
