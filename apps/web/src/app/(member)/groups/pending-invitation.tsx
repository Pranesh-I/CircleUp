import { BlockInviter } from "./block-inviter";
import { AnswerInvitation } from "@/components/answer-invitation";
import { Time } from "@/components/time";
import type { Schemas } from "@/lib/api/client";

export function PendingInvitation({ invitation }: { invitation: Schemas["Invitation"] }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-medium break-words">{invitation.groupName}</p>
        <p className="text-sm break-words text-muted">
          From {invitation.inviterDisplayName || "an unknown member"}. Expires <Time at={invitation.expireTime} />
        </p>
      </div>
      <div className="flex flex-wrap items-start gap-3">
      <AnswerInvitation credential={{ invitationId: invitation.invitationId }} groupName={invitation.groupName} />
      <BlockInviter invitationId={invitation.invitationId} name={invitation.inviterDisplayName || "this person"} />
      </div>
    </li>
  );
}
