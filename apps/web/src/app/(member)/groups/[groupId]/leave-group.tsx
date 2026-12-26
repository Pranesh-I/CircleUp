"use client";

import { useRouter } from "next/navigation";
import { ConfirmAction } from "@/components/confirm-action";
import { unwrap, withKey } from "@/lib/api/client";

/** Leaving is always possible, except for an owner who would leave others behind. */
export function LeaveGroup({ groupId, groupName, isOwner, isAlone, canTransfer }: {
  groupId: string; groupName: string; isOwner: boolean; isAlone: boolean; canTransfer: boolean;
}) {
  const router = useRouter();
  if (isOwner && !isAlone) {
    return (
      <p className="text-muted">
        {canTransfer ? "You own this group. Make another member the owner first. Then you can leave."
        : "You own this group, and it cannot be handed over in its current state. You can leave once it is active again and has another owner."}
      </p>
    );
  }
  return (
    <>
      <p className="mb-4 text-muted">{isOwner ? "You are the only member, so leaving also closes the group." : "You can come back only with a new invitation."}</p>
      <ConfirmAction
        label={isOwner ? "Leave and close group" : "Leave group"}
        title={isOwner ? `Leave and close ${groupName}?` : `Leave ${groupName}?`}
        confirm={isOwner ? "Leave and close" : "Leave"} confirming="Leaving…" isHeld
        perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/leave", { params: { path: { groupId }, header: withKey(key) } }))}
        onDone={() => { router.push("/groups"); router.refresh(); }} // The sidebar lists the groups.
      >
        You lose access to the group&apos;s photos, calls, events and locations at once. Your own debts stay under “Debts” at the top, where you can still settle them.
        {isOwner && " A closed group cannot be opened again."}
      </ConfirmAction>
    </>
  );
}
