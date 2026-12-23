import type { Schemas } from "./api/client";

const GROUP_STATUS: Partial<Record<Schemas["GroupStatus"], { label: string; explanation?: string }>> = {
  GROUP_STATUS_PENDING: { label: "Waiting for members", explanation: "Invite at least one person to start using this group." },
  GROUP_STATUS_ACTIVE: { label: "Active" },
  GROUP_STATUS_RESTRICTED: { label: "Too few members", explanation: "You can see what is here. Invite people to use everything again." },
  GROUP_STATUS_SUSPENDED: { label: "Suspended", explanation: "An administrator suspended this group. You can still leave it and settle your debts." },
  GROUP_STATUS_CLOSED: { label: "Closed", explanation: "This group is closed. You can still see and settle your own debts." },
};

/** Clients must tolerate values added to the contract later. */
export function describeGroupStatus(status: Schemas["GroupStatus"]): { label: string; explanation?: string } {
  return GROUP_STATUS[status] ?? { label: "Unknown status" };
}

export function countMembers(count: number): string {
  return `${count} ${count === 1 ? "member" : "members"}`;
}

/** In UTC, so that the server and the browser render the same text. */
export function formatTime(timestamp: string | undefined): string {
  const date = new Date(timestamp ?? "");
  if (Number.isNaN(date.getTime())) return "an unknown time";
  return `${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date)} UTC`;
}
