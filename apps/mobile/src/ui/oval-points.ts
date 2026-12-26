export interface Size { width: number; height: number }
export interface Point { x: number; y: number }
/** As drawn, with the first and the last button. docs/design/tokens-2.json has the same numbers; a test compares them. */
export const HOME = { width: 326, height: 330, buttons: 8, first: { x: 1.01, y: 66 } };
export const GROUP = { width: 334, height: 206, buttons: 7, first: { x: 3.53, y: 76 } };
const STEPS = 2_000;

/** The lower half of an ellipse, from its left end to its right one, with the length of the line up to each point. */
function trace({ width, height }: Size) {
  const points: (Point & { length: number })[] = [];
  let [length, before] = [0, { x: 0, y: 0 }];
  for (let i = 0; i <= STEPS; i += 1) {
    const angle = (Math.PI * i) / STEPS;
    const point = { x: (width / 2) * (1 - Math.cos(angle)), y: height * Math.sin(angle) };
    length += Math.hypot(point.x - before.x, point.y - before.y);
    points.push({ ...point, length });
    before = point;
  }
  return { points, length };
}

/**
 * The middles of `count` buttons on the line of a half oval of this size, at the same distance from each other, and the same on both sides.
 * The distance is the one of the drawing, so that fewer buttons stand together at the bottom.
 */
export function pointsOnOval(drawn: typeof HOME, width: number, count: number): Point[] {
  const { points, length } = trace({ width, height: drawn.height });
  const start = points.reduce((best, one) => (one.x <= width / 2 && Math.abs(one.y - drawn.first.y) < Math.abs(best.y - drawn.first.y) ? one : best));
  const distance = (length - 2 * start.length) / (drawn.buttons - 1);
  return Array.from({ length: count }, (_, i) => {
    const wanted = length / 2 + (i - (count - 1) / 2) * distance;
    const { x, y } = points.find((one) => one.length >= wanted) ?? points.at(-1)!;
    return { x, y };
  });
}
