import { expect, test } from "vitest";
import { moveStart, readLook } from "@/lib/look";

test.each([
  [undefined, "campfire", false], ["city.narrow", "city", true], ["none.wide", "none", false], ["circles", "circles", false], ["<script>.narrow", "campfire", true], ["", "campfire", false],
])("the look %j", (text, wallpaper, isMenuNarrow) => expect(readLook(text)).toEqual({ wallpaper, isMenuNarrow }));

test("the oval stops at both ends", () => {
  expect(moveStart(0, -1, 9)).toBe(0);
  expect(moveStart(0, 1, 9)).toBe(1);
  expect(moveStart(3, 1, 9)).toBe(3);
  expect(moveStart(0, 1, 4)).toBe(0);
});
