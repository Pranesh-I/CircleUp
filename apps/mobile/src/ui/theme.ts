import { createContext, useContext } from "react";
import { type ColourName, groupColours, neutral, status } from "./colours";

/** What the parts use. Outside a group everything is black and grey, so that the colours of the groups stand out. The design is light only. */
export const light = {
  page: neutral.pageBackground, surface: neutral.surface, side: neutral.neutralTint, ink: neutral.ink, muted: neutral.mutedText, line: neutral.softLine, field: neutral.controlBorder,
  /** Links, icons, focus and marks. */
  accent: neutral.ink,
  /** The main button and what is chosen, with the text on it. */
  fill: neutral.ink, onFill: neutral.surface,
  tint: neutral.neutralTint, warn: status.chipAmberText, warnTint: status.chipAmber, danger: status.dangerText, dangerTint: status.chipRed,
};
export type Colours = typeof light;

export function coloursOf(name: ColourName | undefined): Colours {
  if (!name) return light;
  const { main, onMain, deep, pageTint, softTint, line } = groupColours[name];
  return { ...light, page: pageTint, side: softTint, line, accent: deep, fill: main, onFill: onMain, tint: softTint };
}
/** Everything inside a group has its colour. */
export const GroupColourContext = createContext<ColourName | undefined>(undefined);
export const useColours = () => coloursOf(useContext(GroupColourContext));

export const font = "Inter";
/** Headings, names of groups, initials and large amounts. */
export const display = "Baloo 2";
export const radius = { control: 10, card: 14, groupRow: 18, pill: 22, sheetTop: 28 };
/** The edge of a page on a phone. */
export const EDGE = 16;
