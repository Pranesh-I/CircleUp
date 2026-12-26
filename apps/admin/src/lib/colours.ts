/** The colours stand in globals.css. The order counts: a group that never chose one has the colour that belongs to its ID. */
export const COLOURS = ["blue", "orange", "yellow", "green", "teal", "pink", "violet", "red", "lime"] as const;
export type Colour = (typeof COLOURS)[number];

/** FNV-1a, 32 bits, as on the server and in the phone app. A person has one too: the same everywhere, and it means nothing. */
export function ownColour(id: string): Colour {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(id.toLowerCase())) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return COLOURS[hash % COLOURS.length]!;
}

/** What the server says. An older server says nothing, and a newer one may have colours that this app does not know. */
export function colourOf({ groupId, colour }: { groupId: string; colour?: string }): Colour {
  const chosen = colour?.replace("GROUP_COLOUR_", "").toLowerCase();
  return COLOURS.find((one) => one === chosen) ?? ownColour(groupId);
}
