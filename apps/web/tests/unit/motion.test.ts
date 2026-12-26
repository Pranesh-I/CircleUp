import { expect, test } from "vitest";
import { rollsOf, scramble } from "@/lib/motion";
import { matches, piecesOf } from "@/lib/search";

test("the digits of an amount roll from the digit at the same place, always forwards", () => {
  expect(rollsOf("₹95", "₹1,204")).toEqual([
    { char: "₹" }, { char: "1", from: 0, to: 1 }, { char: "," }, { char: "2", from: 0, to: 2 }, { char: "0", from: 9, to: 10 }, { char: "4", from: 5, to: 14 },
  ]);
  expect(rollsOf("", "7")).toEqual([{ char: "7", from: 0, to: 7 }]);
});

test("a name decodes from the left, and its spaces stay", () => {
  expect(scramble("Weekend hikers", 7, () => 0)).toBe("Weekend AAAAAA");
  expect(scramble("Ana", 3)).toBe("Ana");
});

test("what was searched for is marked, whatever its capitals", () => {
  expect(piecesOf("Water, water!", "WATER")).toEqual([{ text: "Water", isMatch: true }, { text: ", ", isMatch: false }, { text: "water", isMatch: true }, { text: "!", isMatch: false }]);
  expect(piecesOf("Hello", "")).toEqual([{ text: "Hello", isMatch: false }]);
  expect(piecesOf("a.b", ".")).toHaveLength(3);
  expect([matches("Who brings water?", "WATER"), matches("Who", "x")]).toEqual([true, false]);
});
