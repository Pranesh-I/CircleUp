/** Everything that moves in the app follows the same few rules. In the browser only. */
export const isCalm = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Fast at first, then it settles. The same curve as --ease in globals.css. */
export const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/**
 * A row that is gone makes room for the others. It stays closed until the page no longer has it.
 * If it is still there after a while, it was not deleted, so it comes back.
 */
export async function collapse(row: HTMLElement | null | undefined): Promise<void> {
  if (!row || isCalm()) return;
  const { height, paddingTop, paddingBottom, marginTop, marginBottom } = getComputedStyle(row);
  row.classList.add("is-collapsing");
  const animation = row.animate([
    { height, paddingTop, paddingBottom, marginTop, marginBottom, opacity: 1 },
    { height, paddingTop, paddingBottom, marginTop, marginBottom, opacity: 0, transform: "scale(0.97)", offset: 0.35 },
    { height: "0px", minHeight: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px", opacity: 0, transform: "scale(0.97)" },
  ], { duration: 340, easing: EASE, fill: "forwards" });
  setTimeout(() => {
    animation.cancel();
    row.classList.remove("is-collapsing");
  }, 4_000);
  await animation.finished.catch(() => undefined);
}

/** The new look grows as a circle out of the button that was pressed. */
export async function wipe(from: Element, change: () => void): Promise<void> {
  if (isCalm() || !document.startViewTransition) {
    change();
    return;
  }
  const { left, top, width, height } = from.getBoundingClientRect();
  const [x, y] = [left + width / 2, top + height / 2];
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.classList.add("is-wiping");
  const transition = document.startViewTransition(change);
  try {
    await transition.ready;
    root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, { duration: 520, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" });
    await transition.finished;
  } catch {
    // The browser skipped it, for example in a hidden tab. The look itself has changed.
  } finally {
    root.classList.remove("is-wiping");
  }
}

const DIGITS = `${[..."01234567890123456789"].join("\n")}`;

/** For the digits of an amount: where each one starts, counted from the right, so that rupees roll onto rupees. */
export function rollsOf(before: string, after: string): { char: string; from?: number; to?: number }[] {
  const old = [...before].filter((char) => /\d/.test(char)).reverse();
  let place = [...after].filter((char) => /\d/.test(char)).length;
  return [...after].map((char) => {
    if (!/\d/.test(char)) return { char };
    place -= 1;
    const [from, digit] = [Number(old[place] ?? 0), Number(char)];
    return { char, from, to: digit < from ? digit + 10 : digit };
  });
}

/** The digits roll to their places over the text itself, which stays what a screen reader and a search find. */
export function roll(box: HTMLElement, before: string, after: string): () => void {
  if (isCalm() || !/\d/.test(after) || before === after) return () => undefined;
  const cover = document.createElement("span");
  cover.className = "roll";
  cover.ariaHidden = "true";
  let last: Animation | undefined;
  rollsOf(before, after).forEach(({ char, from, to }, i) => {
    const cell = document.createElement("span");
    cell.className = "roll-cell";
    cell.dataset.char = char === " " ? "\u00a0" : char;
    if (from !== undefined && to !== undefined) {
      const strip = document.createElement("span");
      strip.className = "roll-strip";
      strip.dataset.digits = DIGITS;
      cell.classList.add("is-rolling");
      cell.append(strip);
      // The strip has 20 lines, so one digit is 5 % of it.
      last = strip.animate({ transform: [`translateY(${from * -5}%)`, `translateY(${to * -5}%)`] }, { duration: 700 + i * 60, easing: EASE, fill: "both" });
    }
    cover.append(cell);
  });
  const end = () => {
    cover.remove();
    box.classList.remove("is-covered");
  };
  box.classList.add("is-covered");
  box.append(cover);
  void last?.finished.then(end, () => undefined);
  return end;
}

const LETTERS = "ABCDEFGHKLMNPRSTUVXYZ0123456789#+*";
/** The first `done` characters are readable, the others still change. Spaces stay, so the words keep their places. */
export const scramble = (text: string, done: number, random: () => number = Math.random): string =>
  [...text].map((char, i) => (i < done || char === " " ? char : LETTERS[Math.floor(random() * LETTERS.length)])).join("");

/** The text appears letter by letter out of a jumble. Drawn over the text itself, as above. */
export function decode(box: HTMLElement, text: string): () => void {
  if (isCalm() || !text) return () => undefined;
  const cover = document.createElement("span");
  cover.className = "decode";
  cover.ariaHidden = "true";
  const length = [...text].length;
  const start = performance.now();
  const lasts = Math.min(900, 320 + length * 28);
  let frame = 0;
  let drawn = -1;
  const end = () => {
    cancelAnimationFrame(frame);
    cover.remove();
    box.classList.remove("is-covered");
  };
  const draw = (now: number) => {
    const part = (now - start) / lasts;
    if (part >= 1) return end();
    // About 25 pictures a second: faster only flickers.
    const step = Math.floor((now - start) / 40);
    if (step !== drawn) cover.dataset.text = scramble(text, Math.floor(part * length));
    drawn = step;
    frame = requestAnimationFrame(draw);
  };
  cover.dataset.text = scramble(text, 0);
  box.classList.add("is-covered");
  box.append(cover);
  frame = requestAnimationFrame(draw);
  return end;
}
