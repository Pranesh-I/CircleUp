/** Six groups fit on the oval. The arrows move it on by one, and stop at both ends. */
export const ON_OVAL = 6;
export const lastStart = (count: number) => Math.max(0, count - ON_OVAL);
export const moveStart = (start: number, step: 1 | -1, count: number) => Math.min(lastStart(count), Math.max(0, start + step));
