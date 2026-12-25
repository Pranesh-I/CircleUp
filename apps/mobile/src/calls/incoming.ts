import type { Schemas } from "@/lib/api/client";

type Notification = Pick<Schemas["Notification"], "kind" | "data">;
export interface Incoming { groupId: string; callId: string }

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * The call to ring for: the newest one that has not ended and that this phone has not shown yet. The server keeps the message
 * only while the call rings, and never sends it to the caller. The list has the newest message first.
 */
export function findIncoming(notifications: readonly Notification[], shown: ReadonlySet<string>): Incoming | undefined {
  const ended = new Set(notifications.filter((one) => one.kind === "NOTIFICATION_KIND_CALL_ENDED").map((one) => one.data.call_id));
  for (const { kind, data: { call_id: callId = "", group_id: groupId = "" } } of notifications) {
    if (kind === "NOTIFICATION_KIND_INCOMING_CALL" && ID.test(callId) && ID.test(groupId) && !ended.has(callId) && !shown.has(callId)) return { groupId, callId };
  }
  return undefined;
}

/** The call of a push message that the person tapped. */
export const fromPush = (data: unknown): Incoming | undefined => {
  const { kind, call_id, group_id } = (data ?? {}) as Record<string, unknown>;
  return kind === "INCOMING_CALL"
    ? findIncoming([{ kind: "NOTIFICATION_KIND_INCOMING_CALL", data: { call_id: String(call_id), group_id: String(group_id) } }], new Set()) : undefined;
};

/** Nothing rings over a call, or over a call that already rings. */
export const mayRing = (pathname: string) => !/^\/(incoming\/|groups\/[^/]+\/calls\/[^/]+)/.test(pathname);
