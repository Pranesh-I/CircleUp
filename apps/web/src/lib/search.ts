/** The text in pieces, so that what was searched for can be marked. Capital and small letters count as the same. */
export function piecesOf(text: string, wanted: string): { text: string; isMatch: boolean }[] {
  if (!wanted) return [{ text, isMatch: false }];
  const [low, find] = [text.toLowerCase(), wanted.toLowerCase()];
  // A few letters change their length when they become small. Then the places would be wrong.
  if (low.length !== text.length || !find) return [{ text, isMatch: false }];
  const pieces: { text: string; isMatch: boolean }[] = [];
  let at = 0;
  for (let next = low.indexOf(find); next >= 0; next = low.indexOf(find, at)) {
    if (next > at) pieces.push({ text: text.slice(at, next), isMatch: false });
    at = next + find.length;
    pieces.push({ text: text.slice(next, at), isMatch: true });
  }
  if (at < text.length) pieces.push({ text: text.slice(at), isMatch: false });
  return pieces;
}
export const matches = (text: string, wanted: string) => text.toLowerCase().includes(wanted.toLowerCase());
