import { expect, it } from "vitest";
import { ACCOUNT_STATUS, GROUP_STATUS, INVITATION_STATUS, labelOf, valueIn } from "@/lib/labels";
import { addressProblem, cleanAddress, nameProblem, regionCode, regionProblem } from "@/lib/organization";
import { textIn } from "@/lib/return-to";

it("accepts regions that exist, in any case", () => {
  for (const code of ["IN", " in-ka ", "DE"]) expect(regionProblem(code), code).toBeUndefined();
  expect(regionCode(" in-ka ")).toBe("IN-KA");
  for (const code of ["", "India", "I", "QX", "IN-", "IN-KARN", "IN KA"]) expect(regionProblem(code), code).toBeDefined();
});

it("accepts addresses that Identity accepts, and cleans phone numbers as people write them", () => {
  expect(addressProblem("EMAIL", " asha@example.com ")).toBeUndefined();
  for (const text of ["", "asha", "asha@example", "a b@example.com"]) expect(addressProblem("EMAIL", text), text).toBeDefined();
  expect(cleanAddress("PHONE", "+91 (98765) 432-10")).toBe("+919876543210");
  expect(addressProblem("PHONE", "+91 98765 43210")).toBeUndefined();
  for (const text of ["", "98765 43210", "+0123456789", "+91 12", "+91 98765 4321x"]) expect(addressProblem("PHONE", text), text).toBeDefined();
  expect([nameProblem("  "), nameProblem("Club")]).toEqual(["Enter a name.", undefined]);
});

it("has words for statuses, and asks the API only for those that it knows", () => {
  expect(labelOf(ACCOUNT_STATUS, "ACCOUNT_STATUS_SUSPENDED")).toEqual({ text: "Suspended", isBad: true });
  expect(labelOf(GROUP_STATUS, "GROUP_STATUS_NEW" as never)).toEqual({ text: "Unknown" });
  expect(valueIn(INVITATION_STATUS, "ORGANIZATION_INVITATION_STATUS_EXPIRED")).toBe("ORGANIZATION_INVITATION_STATUS_EXPIRED");
  expect([valueIn(ACCOUNT_STATUS, "x"), valueIn(ACCOUNT_STATUS, "toString"), valueIn(ACCOUNT_STATUS, "")]).toEqual([undefined, undefined, undefined]);
  expect([textIn({ a: "1" }, "a"), textIn({ a: ["1", "2"] }, "a"), textIn({}, "a")]).toEqual(["1", "", ""]);
});
