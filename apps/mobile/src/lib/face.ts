/** What pages show for somebody whose name they do not get. */
const NO_NAME = /^Unknown (member|person)\b/;

/** The first letter of the first and of the last word. "" without any letter or digit, and without a name. */
export function initialsOf(name: string): string {
  if (NO_NAME.test(name)) return "";
  // By hand: the phone's JavaScript engine has no Intl.Segmenter. A letter keeps the marks that belong to it.
  const letters = name.replace(/ \(you\)$/, "").trim().split(/\s+/).flatMap((word) => /[\p{L}\p{N}]\p{M}*/u.exec(word)?.[0] ?? []);
  return (letters.length > 1 ? letters[0]! + letters.at(-1)! : letters[0] ?? "").toUpperCase();
}
