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
