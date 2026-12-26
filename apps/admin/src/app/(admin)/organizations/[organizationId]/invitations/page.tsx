import type { Metadata } from "next";
import { Filter } from "@/components/filter";
import { NotAllowed } from "@/components/not-allowed";
import { Outcome } from "@/components/outcome";
import { Status } from "@/components/status";
import { Table } from "@/components/table";
import { BackLink, Card, Empty, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { INVITATION_STATUS, labelOf, optionsOf, valueIn } from "@/lib/labels";
import { textIn, withQuery } from "@/lib/return-to";
import { asAdmin, unlessRefused } from "@/server/admin";
import { Invite } from "./invite";
import { Withdraw } from "./withdraw";

export const metadata: Metadata = { title: "Invitations" };

const PENDING = "ORGANIZATION_INVITATION_STATUS_PENDING";

export default async function InvitationsPage({ params, searchParams }: PageProps<"/organizations/[organizationId]/invitations">) {
  const { organizationId } = await params;
  const query = await searchParams;
  const pageToken = textIn(query, "page");
  const status = valueIn(INVITATION_STATUS, textIn(query, "status")) ?? PENDING;
  const organizationPath = `/organizations/${encodeURIComponent(organizationId)}`;
  const path = `${organizationPath}/invitations`;
  const found = await asAdmin(withQuery(path, query), async (api, admin) => {
    const isOwn = admin.organizations.some((o) => o.organizationId === organizationId);
    // Members of it may read an organization too. Only administrators have anything to do here.
    if (!isOwn && !admin.isPlatform) return undefined;
    return unlessRefused((async () => {
      const [{ organization }, list] = await Promise.all([
        unwrap(api.GET("/v1/organizations/{organizationId}", { params: { path: { organizationId } } })),
        isOwn ? unwrap(api.GET("/v1/organizations/{organizationId}/invitations", { params: { path: { organizationId }, query: { status, pageSize: 25, ...(pageToken && { pageToken }) } } })) : undefined,
      ]);
      return organization && { organization, list };
    })());
  });
  if (!found) return <NotAllowed />;
  const { organization, list } = found;
  return (
    <Outcome key={organizationId}>
      <BackLink href={organizationPath}>{organization.name}</BackLink>
      <PageHeader title={`Invitations to ${organization.name}`}>Whoever accepts one can register, and becomes a member of this organization.</PageHeader>
      <Card title="Invite somebody"><Invite organizationId={organizationId} /></Card>
      <Card title="Invitations">
        {!list && <Notice>Only administrators of this organization can see and withdraw its invitations. You can still invite people.</Notice>}
        {list && (
          <>
            <Filter key={status} path={path} fields={[{ name: "status", label: "Status", value: status, options: optionsOf(INVITATION_STATUS) }]} />
            {list.invitations.length === 0 && <Empty icon="person">There is no invitation with this status.</Empty>}
            {list.invitations.length > 0 && (
              <Table
                label="Invitations" columns={["To", "Status", "Valid until", ...(status === PENDING ? ["Actions"] : [])]}
                rows={list.invitations.map((invitation) => ({
                  key: invitation.invitationId,
                  cells: [
                    invitation.addressHint, <Status key="status" {...labelOf(INVITATION_STATUS, invitation.status)} />, formatTime(invitation.expireTime),
                    ...(status === PENDING ? [<Withdraw key="withdraw" organizationId={organizationId} invitationId={invitation.invitationId} address={invitation.addressHint} />] : []),
                  ],
                }))}
              />
            )}
            <Pagination path={path} query={{ status }} current={pageToken || undefined} next={list.nextPageToken} />
          </>
        )}
      </Card>
    </Outcome>
  );
}
