import { expect, it } from "vitest";
import { forgetToken, keepLink, readLink, waitingToken } from "@/groups/links";
import { check, fieldOf, parseDay } from "@/groups/registration";

it.each([
  ["https://circleup.example/invite#abc%2B1", { kind: "invite", token: "abc+1" }],
  ["  http://localhost:3000/invite#abc ", { kind: "invite", token: "abc" }],
  ["circleup://invite#abc", { kind: "invite", token: "abc" }],
  ["/onboarding#abc", { kind: "onboarding", token: "abc" }],
  ["/invite#50%", { kind: "invite", token: "50%" }],
])("reads the link %s", (link, found) => expect(readLink(link)).toEqual(found));
it.each(["", "abc", "/invite", "/invite#", "/groups/1#abc", "https://a.example/reinvite#abc", "/invite#a b", `/invite#${"x".repeat(1025)}`])("finds no invitation in %j", (link) => expect(readLink(link)).toBeUndefined());

it("keeps the secret of a link until it was used", () => {
  expect(keepLink("/groups")).toBeUndefined();
  expect(keepLink("circleup://invite#abc")).toBe("invite");
  expect(waitingToken("invite")).toBe("abc");
  expect(waitingToken("onboarding")).toBeUndefined();
  forgetToken("invite");
  expect(waitingToken("invite")).toBeUndefined();
});

it.each([["14 8 1999", "1999-08-14"], ["01/02/2000", "2000-02-01"], ["29.2.2004", "2004-02-29"], ["29 2 2003", undefined], ["1999-08-14", undefined], ["14 8 99", undefined], ["31 4 2000", undefined], ["0 1 2000", undefined]])(
  "reads the day %s", (text, day) => expect(parseDay(text)).toBe(day));

it("sends a complete registration", () => expect(check({ displayName: " Anna ", birthday: "14 8 1999", code: " x1 " })).toEqual({
  problems: {}, registration: { displayName: "Anna", dateOfBirth: "1999-08-14", organizationInvitationToken: "x1" },
}));
it("names every problem at once", () => {
  const { registration, problems } = check({ displayName: " ", birthday: "", code: "" });
  expect(registration).toBeUndefined();
  expect(Object.keys(problems).sort()).toEqual(["dateOfBirth", "displayName", "organizationInvitationToken"]);
});
it("refuses a birthday in the future", () => expect(check({ displayName: "A", birthday: "2 1 2027", code: "x" }, "2027-01-01").problems.dateOfBirth).toContain("future"));
it("shows a refusal at its field", () => expect([fieldOf("AGE_NOT_ELIGIBLE"), fieldOf("INVITATION_EXPIRED"), fieldOf("UNAVAILABLE"), fieldOf(undefined)]).toEqual(["dateOfBirth", "organizationInvitationToken", undefined, undefined]));
