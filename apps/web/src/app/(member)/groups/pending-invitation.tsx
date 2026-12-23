import { AnswerInvitation } from "@/components/answer-invitation";
import type { Schemas } from "@/lib/api/client";
import { formatTime } from "@/lib/format";

export function PendingInvitation({ invitation }: { invitation: Schemas["Invitation"] }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-medium break-words">{invitation.groupName}</p>
        <p className="text-sm break-words text-muted">
          From {invitation.inviterDisplayName || "an unknown member"}. Expires {formatTime(invitation.expireTime)}
        </p>
      </div>
      <AnswerInvitation credential={{ invitationId: invitation.invitationId }} groupName={invitation.groupName} />
    </li>
  );
}
