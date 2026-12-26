import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { gather } from "@/app/(member)/groups/[groupId]/location/marker";
import { COLOURS, colourOf, ownColour } from "@/lib/colours";
import { initialsOf } from "@/lib/face";

test.each([
  ["Tomas Berg", "TB"], ["Kofi", "K"], ["Ana Maria de Souza", "AS"], ["  asha   nair ", "AN"], ["Asha Nair (you)", "AN"], ["Asha (you)", "A"],
  ["🌲 Ravi", "R"], ["(Ravi) 2nd", "R2"], ["é́mile", "É́"], ["李 小龙", "李小"], ["🌲", ""], ["", ""], ["Unknown member", ""], ["Unknown member 1a2b", ""], ["Unknown person", ""],
])("the initials of %j are %j", (name, initials) => expect(initialsOf(name)).toBe(initials));

test("an ID always has the same colour, on the server, on the phone and here", () => {
  // Reference values of FNV-1a, 32 bits: "" 811c9dc5, "a" e40c292c, "foobar" bf9cf968.
  expect(["", "a", "foobar"].map(ownColour)).toEqual([0x811c9dc5, 0xe40c292c, 0xbf9cf968].map((hash) => COLOURS[hash % 9]));
  expect(ownColour("0193F0A0-AAAA")).toBe(ownColour("0193f0a0-aaaa"));
  expect(new Set(Array.from({ length: 200 }, (_, i) => ownColour(`account-${i}`))).size).toBe(9);
});

test("a group has the colour that was chosen, or else its own", () => {
  expect(colourOf({ groupId: "a", colour: "GROUP_COLOUR_LIME" })).toBe("lime");
  for (const colour of [undefined, "GROUP_COLOUR_UNSPECIFIED", "GROUP_COLOUR_SILVER"]) expect(colourOf({ groupId: "a", colour })).toBe(ownColour("a"));
});

test("faces that would cover each other become one marker", () => {
  const [a, b, c] = [{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 80, y: 0 }];
  expect(gather([a, b, c], 80)).toEqual([[a, b], [c]]);
  expect(gather([a, b, c], 50)).toEqual([[a], [b], [c]]);
  expect(gather([], 80)).toEqual([]);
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
