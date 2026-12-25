/** What pages show for somebody whose name they do not get. */
const NO_NAME = /^(Account [0-9a-f]{8}|No name)$/;
const COLOURS = 8;

/** The first letter of the first and of the last word. "" without any letter or digit, and without a name. */
export function initialsOf(name: string): string {
  if (NO_NAME.test(name)) return "";
  const letters = name.replace(/ \(you\)$/, "").trim().split(/\s+/).flatMap((word) => {
    const characters = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(word)].map(({ segment }) => segment);
    return characters.find((one) => /^[\p{L}\p{N}]/u.test(one)) ?? [];
  });
  return (letters.length > 1 ? letters[0]! + letters.at(-1)! : letters[0] ?? "").toUpperCase();
}

/** 1 to 8, from the account ID: the same person has the same colour everywhere, also in the mobile app. It means nothing. FNV-1a, 32 bits. */
export function faceNumber(accountId: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(accountId)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return (hash % COLOURS) + 1;
}
