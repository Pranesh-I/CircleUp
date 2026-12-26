import type { Schemas } from "./api/client";

/** Words for a value of the API. `isBad`: something that an administrator or a member may have to act on. */
export interface Label { text: string; isBad?: boolean; /** Everything works. */ isGood?: boolean; /** Not decided yet. */ isWaiting?: boolean; about?: string }

export const ACCOUNT_STATUS: Partial<Record<Schemas["AccountStatus"], Label>> = {
  ACCOUNT_STATUS_ACTIVE: { text: "Active", isGood: true },
  ACCOUNT_STATUS_SUSPENDED: { text: "Suspended", isBad: true },
  ACCOUNT_STATUS_DELETED: { text: "Deleted" },
};
export const GROUP_STATUS: Partial<Record<Schemas["GroupStatus"], Label>> = {
  GROUP_STATUS_ACTIVE: { text: "Active", isGood: true },
  GROUP_STATUS_PENDING: { text: "Waiting for members", isWaiting: true, about: "It has never had enough members, so nothing can be shared or started yet." },
  GROUP_STATUS_RESTRICTED: { text: "Too few members", isWaiting: true, about: "It has fewer members than the rules ask for, so nobody can share or start anything new until more people join." },
  GROUP_STATUS_SUSPENDED: { text: "Suspended", isBad: true, about: "Members can only leave, stop sharing and settle their own debts." },
  GROUP_STATUS_CLOSED: { text: "Closed", about: "Its owner closed it for good." },
};
export const INVITATION_STATUS: Partial<Record<Schemas["OrganizationInvitationStatus"], Label>> = {
  ORGANIZATION_INVITATION_STATUS_PENDING: { text: "Waiting for an answer", isWaiting: true },
  ORGANIZATION_INVITATION_STATUS_ACCEPTED: { text: "Accepted", isGood: true },
  ORGANIZATION_INVITATION_STATUS_DECLINED: { text: "Declined" },
  ORGANIZATION_INVITATION_STATUS_REVOKED: { text: "Withdrawn" },
  ORGANIZATION_INVITATION_STATUS_EXPIRED: { text: "Expired" },
};

export const REPORT_STATUS: Partial<Record<Schemas["ReportStatus"], Label>> = {
  REPORT_STATUS_OPEN: { text: "Open", isBad: true },
  REPORT_STATUS_REVIEWING: { text: "In review", isWaiting: true },
  REPORT_STATUS_RESOLVED: { text: "Resolved", isGood: true },
  REPORT_STATUS_DISMISSED: { text: "Dismissed" },
};
export const REPORT_CATEGORY: Partial<Record<Schemas["ReportCategory"], Label>> = {
  REPORT_CATEGORY_HARASSMENT: { text: "Harassment" },
  REPORT_CATEGORY_INAPPROPRIATE_CONTENT: { text: "Inappropriate content" },
  REPORT_CATEGORY_SPAM: { text: "Spam" },
  REPORT_CATEGORY_SAFETY: { text: "Safety" },
  REPORT_CATEGORY_OTHER: { text: "Something else" },
};
export const REPORT_SUBJECT: Partial<Record<Schemas["ReportSubject"], Label>> = {
  REPORT_SUBJECT_ACCOUNT: { text: "A member" },
  REPORT_SUBJECT_GROUP: { text: "The group" },
  REPORT_SUBJECT_PHOTO: { text: "A photo" },
  REPORT_SUBJECT_EVENT: { text: "An event" },
};

type Labels<Value extends string> = Partial<Record<Value, Label>>;
export const labelOf = <Value extends string>(labels: Labels<Value>, value: Value): Label => labels[value] ?? { text: "Unknown" };
/** What the address asks for, if it is a value that the API knows. */
export const valueIn = <Value extends string>(labels: Labels<Value>, text: string): Value | undefined => (Object.hasOwn(labels, text) ? text as Value : undefined);
export const optionsOf = (labels: Labels<string>): { value: string; label: string }[] => Object.entries(labels).map(([value, label]) => ({ value, label: label!.text }));
