/** What pages show for somebody whose name they do not get. */
const NO_NAME = /^(Account [0-9a-f]{8}|No name)$/;

/** The first letter of the first and of the last word. "" without any letter or digit, and without a name. */
export function initialsOf(name: string): string {
  if (NO_NAME.test(name)) return "";
  const letters = name.replace(/ \(you\)$/, "").trim().split(/\s+/).flatMap((word) => {
    const characters = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(word)].map(({ segment }) => segment);
    return characters.find((one) => /^[\p{L}\p{N}]/u.test(one)) ?? [];
  });
  return (letters.length > 1 ? letters[0]! + letters.at(-1)! : letters[0] ?? "").toUpperCase();
}
