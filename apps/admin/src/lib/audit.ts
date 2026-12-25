import type { Schemas } from "./api/client";

type Entry = Schemas["AuditEntry"];
type Operation = Entry["operation"];

/** What was done, and what `targetId` names. */
const OPERATIONS: Partial<Record<Operation, { text: string; target: "account" | "group" | "rules" | "report" | "photo" | "call" }>> = {
  AUDIT_OPERATION_ACCOUNT_SUSPENDED: { text: "Suspended an account", target: "account" },
  AUDIT_OPERATION_ACCOUNT_REINSTATED: { text: "Reinstated an account", target: "account" },
  AUDIT_OPERATION_GROUP_SUSPENDED: { text: "Suspended a group", target: "group" },
  AUDIT_OPERATION_GROUP_REINSTATED: { text: "Reinstated a group", target: "group" },
  AUDIT_OPERATION_RULES_PUBLISHED: { text: "Published rules", target: "rules" },
  AUDIT_OPERATION_REPORT_RESOLVED: { text: "Closed a report", target: "report" },
  AUDIT_OPERATION_REPORTED_PHOTO_VIEWED: { text: "Looked at a reported photo", target: "photo" },
  AUDIT_OPERATION_REPORTED_PHOTO_DELETED: { text: "Deleted a reported photo", target: "photo" },
  AUDIT_OPERATION_ORGANIZATION_MEMBER_REMOVED: { text: "Ended a membership of an organization", target: "account" },
  AUDIT_OPERATION_PHOTO_DELETED_BY_OWNER: { text: "Deleted a member's photo, as owner of the group", target: "photo" },
  AUDIT_OPERATION_CALL_ENDED_BY_OWNER: { text: "Ended a member's call, as owner of the group", target: "call" },
  AUDIT_OPERATION_ORGANIZATION_ADMIN_APPOINTED: { text: "Appointed an administrator of an organization", target: "account" },
};

/** Operations can be added to the contract later. */
export const describeOperation = (operation: Operation): string => OPERATIONS[operation]?.text ?? "Another action";
export const targetOf = (operation: Operation) => OPERATIONS[operation]?.target;

/** Whose names an entry needs. */
export function accountsIn({ actorAccountId, operation, targetId }: Entry): string[] {
  return targetOf(operation) === "account" ? [actorAccountId, targetId] : [actorAccountId];
}
export function groupIn({ operation, targetId, groupId }: Entry): string | undefined {
  return targetOf(operation) === "group" ? targetId : groupId || undefined;
}
