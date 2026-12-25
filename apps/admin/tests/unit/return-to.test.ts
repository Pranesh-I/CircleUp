import { expect, it } from "vitest";
import { loginHref, safeReturnTo } from "@/lib/return-to";

it.each(["/", "/accounts", "/accounts/g1?page=a%2Fb"])("keeps %s", (path) => {
  expect(safeReturnTo(path)).toBe(path);
});

it.each([
  undefined, null, "", "groups", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example",
  "/a/..//evil.example", "javascript:alert(1)", "/auth/login", "/api/v1/accounts", "/signin", `/${"a".repeat(600)}`,
])("replaces %j with the start page", (path) => {
  expect(safeReturnTo(path)).toBe("/");
});

it("encodes the target in the sign-in link", () => {
  expect(loginHref("/accounts?page=a&b=c")).toBe("/auth/login?returnTo=%2Faccounts%3Fpage%3Da%26b%3Dc");
});
