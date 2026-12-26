import { type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";

const SUBJECTS = ["ACCOUNT", "GROUP", "PHOTO", "EVENT"] as const;
export type Subject = (typeof SUBJECTS)[number];
export interface Reported { subject: Subject; subjectId: string; groupId: string }
export type Category = Schemas["ReportCategory"];

/** The same choices and words as in the web app. */
export const REASONS: [Category, string][] = [
  ["REPORT_CATEGORY_HARASSMENT", "Harassment"], ["REPORT_CATEGORY_INAPPROPRIATE_CONTENT", "Inappropriate content"], ["REPORT_CATEGORY_SPAM", "Spam"],
  ["REPORT_CATEGORY_SAFETY", "Somebody may be in danger"], ["REPORT_CATEGORY_OTHER", "Something else"],
];
/** What Group accepts. */
export const DETAILS_LENGTH = 2000;

/** From the address of the page. */
export const isSubject = (text: string | undefined): text is Subject => SUBJECTS.includes(text as Subject);

/** Tells the administrators about a member, a photo, an event or the group. */
export const sendReport = (api: ApiClient, { subject, subjectId, groupId }: Reported, category: Category, details: string, key: string) => unwrap(
  api.POST("/v1/reports", { params: { header: withKey(key) }, body: { subject: `REPORT_SUBJECT_${subject}`, subjectId, groupId, category, details: details.trim() } }),
);
