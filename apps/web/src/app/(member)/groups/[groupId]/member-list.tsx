"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import { BlockPerson } from "@/components/block-person";
import { ConfirmAction } from "@/components/confirm-action";
import { Face } from "@/components/face";
import { Icon } from "@/components/icon";
import { type PopItem, PopMenu } from "@/components/pop-menu";
import { ReportButton } from "@/components/report-button";
import { SwipeRow } from "@/components/swipe-row";
import { Time } from "@/components/time";
import { toast } from "@/components/toasts";
import { Badge } from "@/components/ui";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { ownColour } from "@/lib/colours";

export interface MemberRow { accountId: string; name: string; joined?: string; isOnline: boolean; lastSeen?: string; isMe: boolean; isOwner: boolean; isBlocked: boolean }

/** Only the owner may remove members or hand the group over. Group checks that again. */
export function MemberList({ groupId, groupName, members, canManage }: {
  groupId: string; groupName: string; members: MemberRow[]; canManage: boolean;
}) {
  const router = useRouter();
  const notice = useRef<HTMLDivElement>(null);

  function finish(text: string) {
    toast(text);
    notice.current?.focus(); // The button that was used is gone, so the keyboard continues at the list.
    router.refresh();
  }

  return (
    <>
      <div ref={notice} tabIndex={-1} />
      <ul className="divide-y divide-line">
        {members.map((member) => <Member key={member.accountId} groupId={groupId} groupName={groupName} member={member} canManage={canManage} onDone={finish} />)}
      </ul>
    </>
  );
}

function Member({ groupId, groupName, member: { accountId, name, joined, isOnline, lastSeen, isMe, isOwner, isBlocked }, canManage, onDone }: {
  groupId: string; groupName: string; member: MemberRow; canManage: boolean; onDone: (text: string) => void;
}) {
  const [handOver, remove, report, block] = [useRef<() => void>(null), useRef<() => void>(null), useRef<() => void>(null), useRef<() => void>(null)];
  const items: PopItem[] = [
    ...(canManage ? [{ label: "Make owner", icon: "check" as const, onSelect: () => handOver.current?.() }] : []),
    { label: "Report", icon: "flag", onSelect: () => report.current?.() },
    isBlocked ? { label: "Unblock in Settings", icon: "block", href: "/settings" } : { label: "Block", icon: "block", onSelect: () => block.current?.() },
    ...(canManage ? [{ label: "Remove from the group", icon: "trash" as const, isDanger: true, onSelect: () => remove.current?.() }] : []),
  ];
  const row = (
    <div className="flex items-center gap-3 py-3">
      <span className={`face-frame colour-${ownColour(accountId)} ${isOnline ? "is-here" : ""}`}><Face name={name} /></span>
      <div className="min-w-0 flex-1">
        <p className="font-medium break-words">{name}{isMe && " (you)"}</p>
        {isOnline ? <p className="is-online">Online now</p> : lastSeen && <p className="text-sm text-muted">Last seen <Time at={lastSeen} /></p>}
        <p className="text-sm text-muted">Joined <Time at={joined} /></p>
      </div>
      {isBlocked && <Badge>Blocked</Badge>}
      {isOwner && <Badge>Owner</Badge>}
      {!isMe && <PopMenu label={`Options for ${name}`} items={items} className="round-button"><Icon name="more" /></PopMenu>}
    </div>
  );
  return (
    <li data-row>
      {canManage && !isMe ? <SwipeRow icon="trash" onSwipe={() => remove.current?.()}>{row}</SwipeRow> : row}
      {!isMe && canManage && (
        <>
          <ConfirmAction
            label="Make owner" ask={handOver} trigger={<></>} variant="secondary"
            title={`Make ${name} the owner?`} confirm="Make owner" confirming="Changing…"
            perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/transfer-ownership", {
              params: { path: { groupId }, header: withKey(key) }, body: { newOwnerAccountId: accountId },
            }))}
            onDone={() => onDone(`${name} is now the owner of this group.`)}
            messages={{
              NOT_A_MEMBER: "This person is no longer in the group.",
              FAILED_PRECONDITION: "This person cannot own the group at the moment. Choose somebody else.",
            }}
          >
            {name} will decide who can join {groupName} and who has to leave. You stay in the group as a member. Only {name} can give it back to you.
          </ConfirmAction>
          <ConfirmAction
            label="Remove" ask={remove} trigger={<></>} isHeld collapses
            title={`Remove ${name} from ${groupName}?`} confirm="Remove" confirming="Removing…"
            perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/members/{accountId}", {
              params: { path: { groupId, accountId }, header: withKey(key) },
            })).catch((error: unknown) => {
              // Already gone, for example after a lost answer. 403 would mean that the owner is.
              if (error instanceof ApiError && error.status === 404 && error.reason === "NOT_A_MEMBER") return;
              throw error;
            })}
            onDone={() => onDone(`${name} is no longer in this group.`)}
          >
            They lose access to the group&apos;s photos, calls, events and locations at once. Debts between them and other members stay, and can still be settled.
          </ConfirmAction>
        </>
      )}
      {!isMe && <ReportButton title={`Report ${name}`} ask={report} trigger={<></>} subject="ACCOUNT" subjectId={accountId} groupId={groupId} />}
      {!isMe && !isBlocked && <BlockPerson name={name} target={{ blockedAccountId: accountId }} trigger={<></>} ask={block} onDone={() => onDone(`${name} is blocked.`)} />}
    </li>
  );
}
