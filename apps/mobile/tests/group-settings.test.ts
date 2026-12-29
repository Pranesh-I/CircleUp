import { expect, it } from "vitest";
import { changeOf, draftOf } from "@/groups/settings";
import type { Schemas } from "@/lib/api/client";
import { ownColour } from "@/ui/colours";

// The same list is a test of the server and of the web app.
it.each([
  ["00000000-0000-4000-8000-000000000000", "orange"], ["3c6ef362-0000-4000-8000-3c6ef3620002", "yellow"], ["daa66d13-0000-4000-8000-daa66d130003", "violet"],
  ["78dde6c4-0000-4000-8000-78dde6c40004", "lime"], ["17156075-0000-4000-8000-171560750005", "teal"], ["538453d7-0000-4000-8000-538453d70007", "green"],
  ["f1bbcd88-0000-4000-8000-f1bbcd880008", "pink"], ["fa8cfb85-0000-4000-8000-fa8cfb850021", "blue"], ["36fbeee7-0000-4000-8000-36fbeee70023", "red"],
])("the group %s is %s until its owner chooses", (id, colour) => expect(ownColour(id)).toBe(colour));

const group = { groupId: "00000000-0000-4000-8000-000000000000", name: "Trip", description: "Old", colour: "GROUP_COLOUR_UNSPECIFIED" } as Schemas["Group"];
it("sends only what changed", () => {
  const before = draftOf(group);
  expect(before).toEqual({ name: "Trip", description: "Old", colour: "orange" });
  expect(changeOf({ ...before, name: " Trip " }, before)).toEqual({});
  expect(changeOf({ ...before, name: " Goa " }, before)).toEqual({ name: "Goa" });
  expect(changeOf({ ...before, description: " " }, before)).toEqual({ description: "" });
  expect(changeOf({ ...before, colour: "lime" }, before)).toEqual({ colour: "GROUP_COLOUR_LIME" });
});
