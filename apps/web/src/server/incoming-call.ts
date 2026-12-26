import "server-only";
import { type ApiClient, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { type IncomingCall, incomingIn, withStatus } from "@/lib/calls";
import { loadNames } from "./names";

/** Notification keeps a message only while its call rings, so more than this is unusual. */
const MOST_CALLS = 3;
/** Signed in, but not registered yet, or suspended: nobody can call them. */
const WITHOUT_CALLS = new Set(["ACCOUNT_NOT_REGISTERED", "ACCOUNT_NOT_ACTIVE"]);

/**
 * The newest call that rings for this person now. The message says only that there is one: Call knows whether it still rings for this
 * person, so an answer on another device ends it here too.
 */
export async function incomingCall(api: ApiClient): Promise<IncomingCall | undefined> {
  const { notifications } = await unwrap(api.GET("/v1/me/notifications", { params: { query: { unreadOnly: true, pageSize: 20 } } })).catch((error: unknown) => {
    if (error instanceof ApiError && WITHOUT_CALLS.has(error.reason)) return { notifications: [] };
    throw error;
  });
  const found = incomingIn(notifications).slice(0, MOST_CALLS);
  if (!found.length) return undefined;
  const me = (await unwrap(api.GET("/v1/me"))).account?.accountId ?? "";
  for (const { groupId, callId } of found) {
    const { call } = await unwrap(api.GET("/v1/groups/{groupId}/calls/{callId}", { params: { path: { groupId, callId } } })).catch((error: unknown) => {
      // It is gone, or this person may not see it any more.
      if (error instanceof ApiError && !error.isAmbiguous && error.status !== 401) return { call: undefined };
      throw error;
    });
    if (!call || !withStatus(call, "RINGING").includes(me)) continue;
    const [names, group] = await Promise.all([
      loadNames(api, [call.initiatorAccountId].filter(Boolean)),
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })).then((answer) => answer.group?.name, () => undefined),
    ]);
    return { groupId, callId, kind: call.kind, isFromEvent: !!call.eventId, caller: names?.get(call.initiatorAccountId) ?? "", group: group ?? "" };
  }
  return undefined;
}
