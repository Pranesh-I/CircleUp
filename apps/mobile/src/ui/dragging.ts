/** Where something from `from` lands after it was moved `by` this far: it changes places with whatever it covers more than half of. `sizes` include the gaps. */
export function targetOf(sizes: number[], from: number, by: number): number {
  const step = by < 0 ? -1 : 1;
  let [rest, to] = [Math.abs(by), from];
  for (let next = from + step; next >= 0 && next < sizes.length && rest > sizes[next]! / 2; next += step) {
    rest -= sizes[next]!;
    to = next;
  }
  return to;
}
export function moved<Item>(items: Item[], from: number, to: number): Item[] {
  const rest = items.filter((_, i) => i !== from);
  return [...rest.slice(0, to), items[from]!, ...rest.slice(to)];
}
