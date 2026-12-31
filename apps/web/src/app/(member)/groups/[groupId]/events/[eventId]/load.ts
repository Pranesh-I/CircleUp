import "server-only";
import { unwrap } from "@/lib/api/client";
import { openOr } from "@/server/closed";
import { asMember } from "@/server/member";
import { isOpen } from "../status";

/** An event, and what this person may do with it. Event checks that again. */
export function loadEvent(path: string, groupId: string, eventId: string) {
  return asMember(path, (api) => openOr(`/groups/${encodeURIComponent(groupId)}/events`, async () => {
    const [{ account }, { group }, { event }] = await Promise.all([
      unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
      unwrap(api.GET("/v1/groups/{groupId}/events/{eventId}", { params: { path: { groupId, eventId } } })),
    ]);
    if (!account || !group || !event) throw new Error("the API returned no event, group or account");
    const isActive = group.status === "GROUP_STATUS_ACTIVE";
    // Cancelling is possible in every group that can be looked at.
    const canCancel = isOpen(event.status) && (event.creatorAccountId === account.accountId || group.ownerAccountId === account.accountId);
    return { me: account, event, groupName: group.name, isActive, canAnswer: isOpen(event.status) && isActive, canCancel, canChange: canCancel && isActive };
  }));
}
