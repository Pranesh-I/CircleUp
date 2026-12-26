"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Face } from "@/components/face";
import { ReportButton } from "@/components/report-button";
import { Time } from "@/components/time";
import { Badge, Notice } from "@/components/ui";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

export interface MemberRow { accountId: string; name: string; joined?: string; isOnline: boolean; lastSeen?: string; isMe: boolean; isOwner: boolean }

/** Only the owner may remove members or hand the group over. Group checks that again. */
export function MemberList({ groupId, groupName, members, canManage }: {
  groupId: string; groupName: string; members: MemberRow[]; canManage: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const notice = useRef<HTMLDivElement>(null);
  // The button that was used is gone, so keyboard and screen reader continue at the result.
  useEffect(() => { if (message) notice.current?.focus(); }, [message]);

  function finish(text: string) {
    setMessage(text);
    router.refresh();
  }

  return (
    <>
      <div ref={notice} tabIndex={-1}>{message && <Notice>{message}</Notice>}</div>
      <ul className="divide-y divide-line">
        {members.map(({ accountId, name, joined, isOnline, lastSeen, isMe, isOwner }) => (
          <li key={accountId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Face name={name} />
              <div className="min-w-0">
                <p className="font-medium break-words">{name}{isMe && " (you)"}</p>
                {isOnline ? <p className="is-online">Online now</p> : lastSeen && <p className="text-sm text-muted">Last seen <Time at={lastSeen} /></p>}
                <p className="text-sm text-muted">Joined <Time at={joined} /></p>
              </div>
            </div>
            {isOwner && <Badge>Owner</Badge>}
            {!isMe && (
              <div className="flex flex-wrap gap-3">
                {canManage && <>
                <ConfirmAction
                  label="Make owner" accessibleLabel={`Make ${name} the owner`} variant="secondary"
                  title={`Make ${name} the owner?`} confirm="Make owner" confirming="Changing…"
                  perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/transfer-ownership", {
                    params: { path: { groupId }, header: withKey(key) }, body: { newOwnerAccountId: accountId },
                  }))}
                  onDone={() => finish(`${name} is now the owner of this group.`)}
                  messages={{
                    NOT_A_MEMBER: "This person is no longer in the group.",
                    FAILED_PRECONDITION: "This person cannot own the group at the moment. Choose somebody else.",
                  }}
                >
                  {name} will decide who can join {groupName} and who has to leave. You stay in the group as a member. Only {name} can give it back to you.
                </ConfirmAction>
                <ConfirmAction
                  label="Remove" accessibleLabel={`Remove ${name}`}
                  title={`Remove ${name} from ${groupName}?`} confirm="Remove" confirming="Removing…"
                  perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/members/{accountId}", {
                    params: { path: { groupId, accountId }, header: withKey(key) },
                  })).catch((error: unknown) => {
                    // Already gone, for example after a lost answer. 403 would mean that the owner is.
                    if (error instanceof ApiError && error.status === 404 && error.reason === "NOT_A_MEMBER") return;
                    throw error;
                  })}
                  onDone={() => finish(`${name} is no longer in this group.`)}
                >
                  They lose access to the group&apos;s photos, calls, events and locations at once. Debts between them and other members stay, and can still be settled.
                </ConfirmAction>
                </>}
                <ReportButton title={`Report ${name}`} accessibleLabel={`Report ${name}`} subject="ACCOUNT" subjectId={accountId} groupId={groupId} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
