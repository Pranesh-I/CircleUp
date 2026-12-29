/** As in the web app, apps/web/src/lib/motion.ts. For the digits of an amount: where each one starts, counted from the right, so that rupees roll onto rupees. */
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

const LETTERS = "ABCDEFGHKLMNPRSTUVXYZ0123456789#+*";
/** The first `done` characters are readable, the others still change. Spaces stay, so the words keep their places. */
export const scramble = (text: string, done: number, random: () => number = Math.random): string =>
  [...text].map((char, i) => (i < done || char === " " ? char : LETTERS[Math.floor(random() * LETTERS.length)])).join("");
