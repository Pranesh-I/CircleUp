import { expect, test } from "vitest";
import { inOrder, moveStart, orderText, readLook } from "@/lib/look";

test.each([
  [undefined, "campfire", false, false], ["city.narrow", "city", true, false], ["none.wide.dark", "none", false, true], ["circles", "circles", false, false], ["<script>.narrow.<b>", "campfire", true, false], ["", "campfire", false, false],
])("the look %j", (text, wallpaper, isMenuNarrow, isDark) => expect(readLook(text)).toEqual({ wallpaper, isMenuNarrow, isDark }));

test("groups stand in the order that was chosen, and new ones follow", () => {
  const groups = ["aaaaaaaa-1", "bbbbbbbb-2", "cccccccc-3", "dddddddd-4"].map((groupId) => ({ groupId }));
  const names = (text?: string) => inOrder(groups, text).map(({ groupId }) => groupId[0]).join("");
  expect(names()).toBe("abcd");
  expect(names(orderText(["CCCCCCCC-3", "aaaaaaaa-1", "gone0000-9"]))).toBe("cabd");
  expect(names("<script>..")).toBe("abcd");
  expect(orderText(Array.from({ length: 90 }, (_, i) => `${10_000_000 + i}-x`)).length).toBeLessThan(400);
});

test("the oval stops at both ends", () => {
  expect(moveStart(0, -1, 9)).toBe(0);
  expect(moveStart(0, 1, 9)).toBe(1);
  expect(moveStart(3, 1, 9)).toBe(3);
  expect(moveStart(0, 1, 4)).toBe(0);
});
