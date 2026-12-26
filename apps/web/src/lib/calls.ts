import type { Schemas } from "./api/client";
import { formatTime } from "./format";

type Call = Schemas["Call"];

export const isOver = (call: Call) => call.status === "CALL_STATUS_ENDED";
export const isVideo = (call: Call) => call.kind === "CALL_KIND_VIDEO";
export const kindOf = (call: Call) => (isVideo(call) ? "Video call" : "Audio call");
export const withStatus = (call: Call, status: string) => call.participants.filter((p) => p.status === `PARTICIPANT_STATUS_${status}`).map((p) => p.accountId);

/** What a page needs to ring. Names that are not known are empty. */
export interface IncomingCall { groupId: string; callId: string; kind: Call["kind"]; isFromEvent: boolean; caller: string; group: string }

const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The calls that these messages announce, the newest first, without those that have ended. The phone app has the same rule. */
export function incomingIn(notifications: Pick<Schemas["Notification"], "kind" | "data">[]): { groupId: string; callId: string }[] {
  const over = new Set(notifications.filter((one) => one.kind === "NOTIFICATION_KIND_CALL_ENDED").map((one) => one.data.call_id));
  const found = new Map<string, { groupId: string; callId: string }>();
  for (const { kind, data: { call_id: callId = "", group_id: groupId = "" } } of notifications) {
    if (kind === "NOTIFICATION_KIND_INCOMING_CALL" && ID.test(callId) && ID.test(groupId) && !over.has(callId) && !found.has(callId)) found.set(callId, { groupId, callId });
  }
  return [...found.values()];
}

/** Why a group has no calls. Not failures: the pages explain them. */
export const CLOSED: Record<string, string> = {
  FEATURE_DISABLED: "Calls are switched off for this group.",
  GROUP_NOT_ACTIVE: "The calls of this group cannot be opened in its current state.",
  AGE_NOT_ELIGIBLE: "You do not meet the age requirement for the calls of this group.",
};

export function listNames(names: string[]): string {
  return new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names);
}

/** "25 Dec 2026, 10:15 UTC, 12 minutes" */
export function describeLength(call: Call): string {
  const minutes = Math.round((Date.parse(call.endTime ?? "") - Date.parse(call.startTime ?? "")) / 60_000);
  const length = Number.isNaN(minutes) ? "" : minutes < 1 ? ", less than a minute" : `, ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  return formatTime(call.startTime) + length;
}
