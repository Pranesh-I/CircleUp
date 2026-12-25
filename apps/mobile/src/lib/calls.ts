import type { Schemas } from "./api/client";
import { formatTime } from "./format";

type Call = Schemas["Call"];

export const isOver = (call: Call) => call.status === "CALL_STATUS_ENDED";
export const isVideo = (call: Call) => call.kind === "CALL_KIND_VIDEO";
export const kindOf = (call: Call) => (isVideo(call) ? "Video call" : "Audio call");
export const withStatus = (call: Call, status: string) => call.participants.filter((p) => p.status === `PARTICIPANT_STATUS_${status}`).map((p) => p.accountId);

/** Why a group has no calls. Not failures: the pages explain them. */
export const CLOSED: Record<string, string> = {
  FEATURE_DISABLED: "Calls are switched off for this group.",
  GROUP_NOT_ACTIVE: "The calls of this group cannot be opened in its current state.",
  AGE_NOT_ELIGIBLE: "You do not meet the age requirement for the calls of this group.",
};

export function listNames(names: string[]): string {
  // By hand: the phone's JavaScript engine has no Intl.ListFormat.
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "25 Dec 2026, 10:15 UTC, 12 minutes" */
export function describeLength(call: Call): string {
  const minutes = Math.round((Date.parse(call.endTime ?? "") - Date.parse(call.startTime ?? "")) / 60_000);
  const length = Number.isNaN(minutes) ? "" : minutes < 1 ? ", less than a minute" : `, ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  return formatTime(call.startTime) + length;
}
