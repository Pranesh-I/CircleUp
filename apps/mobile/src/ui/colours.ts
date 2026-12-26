/** docs/design/tokens-2.css; a test compares the two. */
export const neutral = {
  ink: "#17161f", mutedText: "#56536a", controlBorder: "#77748a", softLine: "#cfccdf", neutralTint: "#e3e1f0", pageBackground: "#f4f3fb", surface: "#ffffff", disabledArrow: "#8a8a8b",
};
export const status = {
  answer: "#157a3e", danger: "#c81e38", dangerText: "#b3142c", leaveCall: "#d3203a", online: "#1b9a4d", onlineText: "#0f6b33",
  chipGreen: "#d5f2df", chipGreenText: "#0f5c2e", chipRed: "#fde0e4", chipRedText: "#96112c", chipAmber: "#ffecbd", chipAmberText: "#624400", chipNeutral: "#e7e5f0", chipNeutralText: "#3d3a4d",
};

export interface GroupColour { main: string; onMain: string; deep: string; pageTint: string; softTint: string; line: string }
/** The order counts, see `ownColour`. */
export const groupColours = {
  blue: { main: "#2f4bff", onMain: "#ffffff", deep: "#203eff", pageTint: "#eaedff", softTint: "#c5cdff", line: "#acb7ff" },
  orange: { main: "#ff7a3d", onMain: "#17161f", deep: "#a83500", pageTint: "#fff2ec", softTint: "#ffdac9", line: "#ffcab1" },
  yellow: { main: "#ffc72e", onMain: "#17161f", deep: "#755600", pageTint: "#fff9ea", softTint: "#ffefc4", line: "#ffe9ab" },
  green: { main: "#1fb35c", onMain: "#17161f", deep: "#106b36", pageTint: "#e9f7ef", softTint: "#c0ead1", line: "#a5e1be" },
  teal: { main: "#12bfd0", onMain: "#17161f", deep: "#076770", pageTint: "#e7f9fa", softTint: "#bdedf2", line: "#a0e5ec" },
  pink: { main: "#ff6594", onMain: "#17161f", deep: "#bc0039", pageTint: "#fff0f4", softTint: "#ffd4e1", line: "#ffc1d4" },
  violet: { main: "#8245f5", onMain: "#ffffff", deep: "#6d23f9", pageTint: "#f2ecfe", softTint: "#dccbfc", line: "#cdb5fb" },
  red: { main: "#d92d3a", onMain: "#ffffff", deep: "#b61d28", pageTint: "#fbeaeb", softTint: "#f4c4c8", line: "#f0abb0" },
  lime: { main: "#a3dc2f", onMain: "#17161f", deep: "#48640e", pageTint: "#f6fcea", softTint: "#e5f5c5", line: "#daf1ac" },
} satisfies Record<string, GroupColour>;
export type ColourName = keyof typeof groupColours;
export const colourNames = Object.keys(groupColours) as ColourName[];

/** The colour that belongs to an ID as long as nobody chose one: FNV-1a, 32 bits, as in the contract. The same for a person's tile in a call. */
export function ownColour(id: string): ColourName {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(id.toLowerCase())) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return colourNames[hash % colourNames.length]!;
}

/** What the server says. An older server says nothing, and a newer one may have colours that this app does not know. */
export function colourOf({ groupId, colour }: { groupId: string; colour?: string }): ColourName {
  const chosen = colour?.replace("GROUP_COLOUR_", "").toLowerCase() as ColourName | undefined;
  return chosen && chosen in groupColours ? chosen : ownColour(groupId);
}
