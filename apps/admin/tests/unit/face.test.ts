import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { COLOURS, colourOf, ownColour } from "@/lib/colours";
import { initialsOf } from "@/lib/face";

test.each([
  ["Tomas Berg", "TB"], ["Kofi", "K"], ["Ana Maria de Souza", "AS"], ["  asha   nair ", "AN"], ["Asha Nair (you)", "AN"], ["Asha (you)", "A"],
  ["🌲 Ravi", "R"], ["(Ravi) 2nd", "R2"], ["é́mile", "É́"], ["李 小龙", "李小"], ["🌲", ""], ["", ""], ["Account 1a2b3c4d", ""], ["Account Manager", "AM"], ["No name", ""],
])("the initials of %j are %j", (name, initials) => expect(initialsOf(name)).toBe(initials));

test("a group has the colour that was chosen, or else its own", () => {
  expect(colourOf({ groupId: "a", colour: "GROUP_COLOUR_LIME" })).toBe("lime");
  for (const colour of [undefined, "GROUP_COLOUR_UNSPECIFIED", "GROUP_COLOUR_SILVER"]) expect(colourOf({ groupId: "a", colour })).toBe(ownColour("a"));
});

test("the app has the colours of the design", () => {
  const values = (text: string) => [...text.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name!.replace("group-", ""), value]);
  const [app, design] = ["src/app/globals.css", "../../docs/design/tokens-2.css"].map((path) => readFileSync(path, "utf8")) as [string, string];
  const inApp = [...app.matchAll(/colour-(\w+) \{(.*)\}/g)].map(([, name, text]) => [name, values(text!)]);
  expect(inApp).toEqual([...design.matchAll(/\.group-(\w+) \{(.*)\}/g)].map(([, name, text]) => [name, values(text!)]));
  expect(inApp.map(([name]) => name)).toEqual(COLOURS);
  const neutral = values(app.slice(app.indexOf(":root"), app.indexOf("/* The nine"))).map(([, value]) => value);
  const known = values(design.slice(0, design.indexOf(".group-"))).map(([, value]) => value);
  expect(neutral.length).toBeGreaterThan(10);
  expect(neutral.filter((value) => !known.includes(value))).toEqual([]);
});

/** WCAG 2: at least 4.5 for text. */
function contrast(one: number[], other: number[]): number {
  const [a, b] = [one, other].map((colour) => {
    const [r, g, b] = colour.map((part) => (part / 255 <= 0.03928 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }) as [number, number];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const partsOf = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

test("everything can be read in the dark look", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const at = css.indexOf('[data-theme="dark"] {');
  const dark = Object.fromEntries([...css.slice(at, css.indexOf("\n}", at)).matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, partsOf(value!)])) as Record<string, number[]>;
  const readable = (text: string, under: string) => expect(contrast(dark[text]!, dark[under]!), `${text} on ${under}`).toBeGreaterThanOrEqual(4.5);
  for (const under of ["page", "surface", "tint"]) for (const text of ["ink", "muted"]) readable(text, under);
  for (const name of ["warn", "danger", "good"]) readable(name, `${name}-tint`);
  readable("danger", "surface");
  readable("on-side", "side");
});
