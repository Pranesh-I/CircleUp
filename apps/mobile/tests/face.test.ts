import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { faceNumber, initialsOf } from "@/lib/face";
import { dark, faces, light } from "@/ui/theme";

vi.mock("react-native", () => ({ useColorScheme: () => "light" }));

// The same examples as in apps/web, because a person must look the same on both.
test.each([
  ["Tomas Berg", "TB"], ["Kofi", "K"], ["Ana Maria de Souza", "AS"], ["  asha   nair ", "AN"], ["Asha Nair (you)", "AN"], ["Asha (you)", "A"],
  ["🌲 Ravi", "R"], ["(Ravi) 2nd", "R2"], ["é́mile", "É́"], ["李 小龙", "李小"], ["🌲", ""], ["", ""], ["Unknown member", ""], ["Unknown member 1a2b", ""], ["Unknown person", ""],
])("the initials of %j are %j", (name, initials) => expect(initialsOf(name)).toBe(initials));

test("a colour depends only on the account ID", () => {
  expect(["", "a", "foobar"].map(faceNumber)).toEqual([0x811c9dc5, 0xe40c292c, 0xbf9cf968].map((hash) => (hash % 8) + 1));
});

test("the app has the colours of the design", () => {
  const [day = "", night = "", rest = ""] = readFileSync("../../docs/design/tokens.css", "utf8").split("}");
  const colours = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name!.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), value]));
  expect(colours(day)).toEqual(light);
  expect(colours(night)).toEqual(dark);
  expect(Object.values(colours(rest)).slice(1)).toEqual(faces);
});
