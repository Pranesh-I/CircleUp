import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { linkFor, readLink } from "@/groups/links";
import { describeMissing } from "@/lib/format";
import { inOrder, orderOf, readSettings } from "@/settings";
import { colourNames, colourOf, groupColours, neutral, ownColour, status } from "@/ui/colours";
import { lastStart, moveStart } from "@/ui/half-dozen";
import { GROUP, HOME, pointsOnOval } from "@/ui/oval-points";
import { matches, piecesOf } from "@/chat/search";
import { moved, targetOf } from "@/ui/dragging";
import { rollsOf, scramble } from "@/ui/moving-text";
import { coloursOf, radius } from "@/ui/theme";

vi.mock("expo-secure-store", () => ({}));
vi.mock("react-native", () => ({}));

const css = readFileSync("../../docs/design/tokens-2.css", "utf8");
const tokens = JSON.parse(readFileSync("../../docs/design/tokens-2.json", "utf8")) as { radius: object; oval: Record<string, { points: [number, number][] }> };
const values = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name!.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()), value]));

test("the app has the colours and corners of the design", () => {
  expect({ ...neutral, ...status }).toEqual(values(css.slice(css.indexOf(":root"), css.indexOf(".group-"))));
  const groups = [...css.matchAll(/\.group-(\w+) \{(.*)\}/g)].map(([, name, text]) => [name, values(text!.replaceAll("--group-", "--"))]);
  expect(groups).toEqual(Object.entries(groupColours)); // Also in the same order, on which the colour of a group depends.
  expect(radius).toEqual(tokens.radius);
});

test("an ID always has the same colour, on the server, on the web and here", () => {
  // FNV-1a, 32 bits: published values for "", "a" and "foobar".
  expect(["", "a", "foobar"].map(ownColour)).toEqual([0x811c9dc5, 0xe40c292c, 0xbf9cf968].map((hash) => colourNames[hash % 9]));
  expect(ownColour("0193F0A0-AAAA-7000-8000-000000000001")).toBe(ownColour("0193f0a0-aaaa-7000-8000-000000000001"));
});

test("a group has the colour that was chosen, or else its own", () => {
  expect(colourOf({ groupId: "a", colour: "GROUP_COLOUR_LIME" })).toBe("lime");
  for (const colour of [undefined, "GROUP_COLOUR_UNSPECIFIED", "GROUP_COLOUR_SILVER"]) expect(colourOf({ groupId: "a", colour })).toBe(ownColour("a"));
});

test.each([["home", HOME, "mobileHome"], ["group", GROUP, "mobileGroup"]] as const)("the buttons of the %s oval stand where they are drawn", (_, drawn, name) => {
  const wanted = tokens.oval[name]!.points;
  pointsOnOval(drawn, drawn.width, wanted.length).forEach(({ x, y }, i) => {
    expect(Math.abs((x / drawn.width) * 100 - wanted[i]![0])).toBeLessThan(1);
    expect(Math.abs(y - wanted[i]![1])).toBeLessThan(1.5);
  });
});

test("fewer groups stand together in the middle", () => {
  expect(pointsOnOval(HOME, 326, 0)).toEqual([]);
  const [only] = pointsOnOval(HOME, 326, 1);
  expect(only!.x).toBeCloseTo(163, 0);
  expect(only!.y).toBeCloseTo(330, 0);
  const [left, right] = pointsOnOval(HOME, 326, 2);
  expect(left!.x + right!.x).toBeCloseTo(326, 0);
});

test("the arrows move by one group and stop at both ends", () => {
  expect([lastStart(3), lastStart(6), lastStart(8)]).toEqual([0, 0, 2]);
  expect([moveStart(0, -1, 8), moveStart(0, 1, 8), moveStart(2, 1, 8), moveStart(0, 1, 6)]).toEqual([0, 1, 2, 0]);
});

test("unknown or damaged settings become the usual ones", () => {
  const usual = { wallpaper: "campfire", callPosition: "centre", isDark: false, order: [] };
  for (const text of [null, "", "{", "null", "7", '{"wallpaper":"beach","callPosition":3,"isDark":"yes","order":"abc"}']) expect(readSettings(text)).toEqual(usual);
  expect(readSettings('{"wallpaper":"none","callPosition":"huge","isDark":true,"order":["ab",7]}')).toEqual({ wallpaper: "none", callPosition: "huge", isDark: true, order: ["ab"] });
});

test("an invitation link from the phone can be read again", () => {
  const link = linkFor("http://localhost:3000", "invite", "a+b/c=");
  expect(link).toBe("http://localhost:3000/invite#a%2Bb%2Fc%3D");
  expect(readLink(link)).toEqual({ kind: "invite", token: "a+b/c=" });
});

test("the smallest group size is what the rules say", () => {
  expect(describeMissing(1, 3)).toBe("It needs 3 members and has 1.");
  expect([describeMissing(3, 3), describeMissing(1, undefined)]).toEqual([undefined, undefined]);
});

test("groups stand in the order that was chosen, and new ones follow", () => {
  const groups = ["aaaaaaaa-1", "bbbbbbbb-2", "cccccccc-3", "dddddddd-4"].map((groupId) => ({ groupId }));
  const names = (order: string[]) => inOrder(groups, order).map(({ groupId }) => groupId[0]).join("");
  expect(names([])).toBe("abcd");
  expect(names(orderOf(["CCCCCCCC-3", "aaaaaaaa-1", "gone0000-9"]))).toBe("cabd");
});

test("the digits of an amount roll forwards from the digit at the same place, and a name decodes from the left", () => {
  expect(rollsOf("₹95", "₹1,204")).toEqual([
    { char: "₹" }, { char: "1", from: 0, to: 1 }, { char: "," }, { char: "2", from: 0, to: 2 }, { char: "0", from: 9, to: 10 }, { char: "4", from: 5, to: 14 },
  ]);
  expect(scramble("Weekend hikers", 7, () => 0)).toBe("Weekend AAAAAA");
});

/** WCAG 2: at least 4.5 for text. */
function contrast(one: string, other: string): number {
  const [a, b] = [one, other].map((hex) => {
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  });
  return (Math.max(a!, b!) + 0.05) / (Math.min(a!, b!) + 0.05);
}
test.each([undefined, ...colourNames])("everything can be read in the dark look (%s)", (name) => {
  const { page, surface, tint, ink, muted, accent, danger, dangerTint, warn, warnTint, fill, onFill } = coloursOf(name, true);
  for (const under of [page, surface, tint]) for (const text of [ink, muted]) expect(contrast(text, under)).toBeGreaterThanOrEqual(4.5);
  for (const [text, under] of [[accent, surface], [accent, page], [danger, surface], [danger, dangerTint], [warn, warnTint]] as const) expect(contrast(text, under)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(onFill, fill)).toBeGreaterThanOrEqual(Math.min(contrast(coloursOf(name, false).onFill, coloursOf(name, false).fill) - 0.01, 7));
});

test("finds words in a message, and marks them", () => {
  expect(piecesOf("Water, water!", "WATER")).toEqual([{ text: "Water", isMatch: true }, { text: ", ", isMatch: false }, { text: "water", isMatch: true }, { text: "!", isMatch: false }]);
  expect(piecesOf("Hello", "")).toEqual([{ text: "Hello", isMatch: false }]);
  expect([matches("Bring WATER", "water"), matches("Bring bread", "water")]).toEqual([true, false]);
});

test("puts a dragged group where it covers more than half of another one", () => {
  const sizes = [100, 60, 100];
  expect([0, 25, 40, 115, 900].map((by) => targetOf(sizes, 0, by))).toEqual([0, 0, 1, 2, 2]);
  expect([-20, -60, -135, -900].map((by) => targetOf(sizes, 2, by))).toEqual([2, 1, 0, 0]);
  expect([moved(["a", "b", "c"], 0, 2), moved(["a", "b", "c"], 2, 0)]).toEqual([["b", "c", "a"], ["c", "a", "b"]]);
});
