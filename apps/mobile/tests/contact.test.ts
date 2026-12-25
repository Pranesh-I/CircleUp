import { expect, it } from "vitest";
import { parseContact } from "@/lib/contact";

it.each([
  ["asha@example.com", { kind: "email", address: "asha@example.com" }],
  ["+91 98765 43210", { kind: "phone", address: "+919876543210" }],
  ["+1 (555) 010-0199", { kind: "phone", address: "+15550100199" }],
])("reads %s", (text, expected) => expect(parseContact(text)).toEqual(expected));

it.each(["", "asha", "asha@", "a b@example.com", "98765 43210", "+0123456789", "+12"])("refuses %j", (text) => {
  expect(parseContact(text)).toBeUndefined();
});
