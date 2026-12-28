import { expect, it } from "vitest";
import { invitationText, parseContact, parseEmail, smsHref, whatsAppHref } from "@/lib/contact";

it.each([
  ["asha@example.com", { kind: "email", address: "asha@example.com" }],
  ["+91 98765 43210", { kind: "phone", address: "+919876543210" }],
  ["+1 (555) 010-0199", { kind: "phone", address: "+15550100199" }],
])("reads %s", (text, expected) => expect(parseContact(text)).toEqual(expected));

it.each(["", "asha", "asha@", "a b@example.com", "98765 43210", "+0123456789", "+12"])("refuses %j", (text) => {
  expect(parseContact(text)).toBeUndefined();
});

it("prepares a message that keeps the whole link", () => {
  const text = invitationText("Tea & talk", "https://circleup.example/invite#a%2Bb");
  const url = new URL(whatsAppHref("+919876543210", text));
  expect([url.origin + url.pathname, url.searchParams.get("text"), url.hash]).toEqual(["https://wa.me/919876543210", "Join Tea & talk on CircleUp: https://circleup.example/invite#a%2Bb", ""]);
  const sms = smsHref("+919876543210", text);
  expect(sms.startsWith("sms:+919876543210?body=")).toBe(true);
  expect(decodeURIComponent(sms.split("body=")[1]!)).toBe(text);
});

it.each([["asha@example.com", { kind: "email", address: "asha@example.com" }], ["+91 98765 43210", undefined], ["asha", undefined]])("takes only an email address: %s", (text, expected) => {
  expect(parseEmail(text)).toEqual(expected);
});
