import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { faceNumber, initialsOf } from "@/lib/face";

test.each([
  ["Tomas Berg", "TB"], ["Kofi", "K"], ["Ana Maria de Souza", "AS"], ["  asha   nair ", "AN"], ["Asha Nair (you)", "AN"], ["Asha (you)", "A"],
  ["🌲 Ravi", "R"], ["(Ravi) 2nd", "R2"], ["é́mile", "É́"], ["李 小龙", "李小"], ["🌲", ""], ["", ""], ["Account 1a2b3c4d", ""], ["Account Manager", "AM"], ["No name", ""],
])("the initials of %j are %j", (name, initials) => expect(initialsOf(name)).toBe(initials));

test("a colour depends only on the account ID", () => {
  // Reference values of FNV-1a, 32 bits: "" 811c9dc5, "a" e40c292c, "foobar" bf9cf968.
  expect(["", "a", "foobar"].map(faceNumber)).toEqual([0x811c9dc5, 0xe40c292c, 0xbf9cf968].map((hash) => (hash % 8) + 1));
  const used = new Set(Array.from({ length: 200 }, (_, i) => faceNumber(`account-${i}`)));
  expect([...used].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});

test("the app has the colours of the design", () => {
  const colours = (path: string) => [...readFileSync(path, "utf8").matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => `${name} ${value}`);
  // Light, the faces, dark; the design lists the faces last.
  expect(colours("src/app/globals.css").sort()).toEqual(colours("../../docs/design/tokens.css").sort());
});
