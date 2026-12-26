import type { Schemas } from "./api/client";

const GROUP_STATUS: Partial<Record<Schemas["GroupStatus"], { label: string; explanation?: string }>> = {
  GROUP_STATUS_PENDING: { label: "Waiting for members", explanation: "This group can be used when more people have joined." },
  GROUP_STATUS_ACTIVE: { label: "Active" },
  GROUP_STATUS_RESTRICTED: { label: "Too few members", explanation: "You can see what is here. Everything works again when more people have joined." },
  GROUP_STATUS_SUSPENDED: { label: "Suspended", explanation: "An administrator suspended this group. You can still leave it and settle your debts." },
  GROUP_STATUS_CLOSED: { label: "Closed", explanation: "This group is closed. You can still see and settle your own debts." },
};

/** Clients must tolerate values added to the contract later. */
export function describeGroupStatus(status: Schemas["GroupStatus"]): { label: string; explanation?: string } {
  return GROUP_STATUS[status] ?? { label: "Unknown status" };
}

/** The number comes from the rules of the administrators, and may be unknown. */
export function describeMissing(memberCount: number, minimum: number | undefined): string | undefined {
  return minimum && memberCount < minimum ? `It needs ${countMembers(minimum)} and has ${memberCount}.` : undefined;
}

export function countMembers(count: number): string {
  return `${count} ${count === 1 ? "member" : "members"}`;
}

/** Decimal units, as the limits are defined: 1 GB is 1,000,000,000 bytes. */
export function formatBytes(bytes: number): string {
  const [unit, size] = bytes >= 1e9 ? ["GB", 1e9] as const : bytes >= 1e6 ? ["MB", 1e6] as const : ["kB", 1e3] as const;
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }).format(bytes / size)} ${unit}`;
}

/** The day in UTC. */
export function formatDate(timestamp: string | undefined): string {
  const date = new Date(timestamp ?? "");
  return Number.isNaN(date.getTime()) ? "an unknown date" : new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

/** The day on this phone's clock. */
export function localDay(timestamp: string | undefined): string {
  const date = new Date(timestamp ?? "");
  return Number.isNaN(date.getTime()) ? "an unknown date" : formatDate(new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString());
}

/** When somebody was here the last time. Nothing if that is not known. */
export function describeLastSeen(timestamp: string | undefined, now: number): string | undefined {
  const minutes = Math.floor((now - Date.parse(timestamp ?? "")) / 60_000);
  if (Number.isNaN(minutes)) return undefined;
  if (minutes < 1) return "Last seen less than a minute ago";
  if (minutes < 60) return `Last seen ${minutes} min ago`;
  return minutes < 24 * 60 ? `Last seen ${Math.floor(minutes / 60)} h ago` : `Last seen ${localDay(timestamp)}`;
}

/** The day and the time on this phone's clock. */
export function formatTime(timestamp: string | undefined): string {
  const date = new Date(timestamp ?? "");
  if (Number.isNaN(date.getTime())) return "an unknown time";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(local);
}
