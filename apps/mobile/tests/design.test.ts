import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { linkFor, readLink } from "@/groups/links";
import { describeMissing } from "@/lib/format";
import { readSettings } from "@/settings";
import { colourNames, colourOf, groupColours, neutral, ownColour, status } from "@/ui/colours";
import { lastStart, moveStart } from "@/ui/half-dozen";
import { GROUP, HOME, pointsOnOval } from "@/ui/oval-points";
import { radius } from "@/ui/theme";

vi.mock("expo-secure-store", () => ({}));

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
  const usual = { wallpaper: "campfire", callPosition: "centre" };
  for (const text of [null, "", "{", "null", "7", '{"wallpaper":"beach","callPosition":3}']) expect(readSettings(text)).toEqual(usual);
  expect(readSettings('{"wallpaper":"none","callPosition":"huge"}')).toEqual({ wallpaper: "none", callPosition: "huge" });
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
