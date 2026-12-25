import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { accountsIn, describeOperation, groupIn } from "@/lib/audit";
import type { Schemas } from "@/lib/api/client";

const entry = (operation: string, fields: Partial<Schemas["AuditEntry"]> = {}) => ({ actorAccountId: "me", targetId: "it", groupId: "", operation: `AUDIT_OPERATION_${operation}`, ...fields }) as Schemas["AuditEntry"];

it("has words for every operation in the contract, and survives a new one", () => {
  const operations = new Set(readFileSync("src/lib/api/schema.ts", "utf8").match(/AUDIT_OPERATION_\w+/g));
  operations.delete("AUDIT_OPERATION_UNSPECIFIED");
  expect(operations.size).toBeGreaterThan(5);
  expect([...operations].filter((o) => describeOperation(o as Schemas["AuditOperation"]) === "Another action")).toEqual([]);
  expect(describeOperation(entry("NEW").operation)).toBe("Another action");
});

it("looks up names only for what is a person or a group", () => {
  expect(accountsIn(entry("ACCOUNT_SUSPENDED"))).toEqual(["me", "it"]);
  expect(accountsIn(entry("RULES_PUBLISHED"))).toEqual(["me"]);
  expect(groupIn(entry("GROUP_SUSPENDED"))).toBe("it");
  expect(groupIn(entry("REPORT_RESOLVED", { groupId: "g" }))).toBe("g");
  expect(groupIn(entry("RULES_PUBLISHED"))).toBeUndefined();
});
