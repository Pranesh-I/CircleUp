import { expect, test } from "vitest";
import { initialsOf } from "@/lib/face";

// The same examples as in apps/web, because a person must look the same on both.
test.each([
  ["Tomas Berg", "TB"], ["Kofi", "K"], ["Ana Maria de Souza", "AS"], ["  asha   nair ", "AN"], ["Asha Nair (you)", "AN"], ["Asha (you)", "A"],
  ["🌲 Ravi", "R"], ["(Ravi) 2nd", "R2"], ["é́mile", "É́"], ["李 小龙", "李小"], ["🌲", ""], ["", ""], ["Unknown member", ""], ["Unknown member 1a2b", ""], ["Unknown person", ""],
])("the initials of %j are %j", (name, initials) => expect(initialsOf(name)).toBe(initials));
