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

export const countVotes = (count: number) => `${count} ${count === 1 ? "vote" : "votes"}`;

/** Decimal units, as the limits are defined: 1 GB is 1,000,000,000 bytes. */
export function formatBytes(bytes: number): string {
  const [unit, size] = bytes >= 1e9 ? ["GB", 1e9] as const : bytes >= 1e6 ? ["MB", 1e6] as const : ["kB", 1e3] as const;
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }).format(bytes / size)} ${unit}`;
}

/** The day in this time zone. The date of an expense is a day and not a moment, kept as noon in UTC: it needs no zone. */
export function formatDate(timestamp: string | undefined, zone = "UTC"): string {
  const date = new Date(timestamp ?? "");
  return Number.isNaN(date.getTime()) ? "an unknown date" : new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: zone }).format(date);
}

/** In the viewer's own zone. Without one in UTC, and it says so. Pages use <Time>, which knows the zone. */
export function formatTime(timestamp: string | undefined, zone?: string): string {
  const date = new Date(timestamp ?? "");
  if (Number.isNaN(date.getTime())) return "an unknown time";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: zone ?? "UTC" }).format(date) + (zone ? "" : " UTC");
}

/** Only the time of day, where the day stands above it. */
export function formatClock(timestamp: string | undefined, zone?: string): string {
  return formatTime(timestamp, zone).split(", ").at(-1)!;
}
