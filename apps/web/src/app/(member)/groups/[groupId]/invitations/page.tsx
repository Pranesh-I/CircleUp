import type { Metadata } from "next";
import Link from "@/components/link";
import { Card, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatTime } from "@/lib/format";
import { asMember } from "@/server/member";
import { InviteAddress } from "./invite-address";
import { InvitationLink, WithdrawInvitation } from "./invitation-link";

export const metadata: Metadata = { title: "Invitations" };

export default async function InvitationsPage({ params, searchParams }: PageProps<"/groups/[groupId]/invitations">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}/invitations`;
  const { group, isOwner, pending } = await asMember(path, async (api) => {
    const [me, details] = await Promise.all([
      unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
    ]);
    if (!details.group || !me.account) throw new Error("the API returned no group or account");
    const isOwner = details.group.ownerAccountId === me.account.accountId;
    return {
      group: details.group,
      isOwner,
      pending: isOwner ? await unwrap(api.GET("/v1/groups/{groupId}/invitations", {
        params: { path: { groupId }, query: { status: "INVITATION_STATUS_PENDING", pageSize: 20, pageToken } },
      })).catch((error: unknown) => {
        // Group cannot list invitations yet. Creating a link works without the list.
        if (error instanceof ApiError && error.reason === "NOT_IMPLEMENTED") return undefined;
        throw error;
      }) : undefined,
    };
  });

  return (
    <>
      <p className="mb-3"><Link href={`/groups/${group.groupId}`} className="text-accent underline">Back to {group.name}</Link></p>
      <PageHeader title={`Invite people to ${group.name}`} />
      {!isOwner ? <Card><p>Only the owner of the group can invite people.</p></Card> : (
        <>
          <Card title="Invite by email or phone"><InviteAddress groupId={group.groupId} /></Card>
          <Card title="Invitation link"><InvitationLink groupId={group.groupId} /></Card>
          <Card title="Open invitations">
            {!pending ? <p className="text-muted">Open invitations cannot be shown or withdrawn yet. A link stops working once it is used or expires.</p>
            : pending.invitations.length === 0 ? <p className="text-muted">There are no open invitations.</p> : (
              <ul className="divide-y divide-line">
                {pending.invitations.map((invitation) => {
                  const label = invitation.addressHint || "Invitation link";
                  return (
                    <li key={invitation.invitationId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <p className="break-all">{label}</p>
                        <p className="text-sm text-muted">Expires {formatTime(invitation.expireTime)}</p>
                      </div>
                      <WithdrawInvitation groupId={group.groupId} invitationId={invitation.invitationId} label={label} />
                    </li>
                  );
                })}
              </ul>
            )}
            {pending && <Pagination path={path} current={pageToken} next={pending.nextPageToken} />}
          </Card>
        </>
      )}
    </>
  );
}
