import type { Metadata } from "next";
import { Facts } from "@/components/facts";
import { Decode } from "@/components/moving-text";
import { NotAllowed } from "@/components/not-allowed";
import { Outcome } from "@/components/outcome";
import { Person } from "@/components/person";
import { Table } from "@/components/table";
import { BackLink, ButtonLink, Card, Empty, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { textIn, withQuery } from "@/lib/return-to";
import { regionName } from "@/lib/rules";
import { asAdmin, unlessRefused } from "@/server/admin";
import { MemberActions } from "./member-actions";
import { Rename } from "./rename";

export const metadata: Metadata = { title: "Organization" };

export default async function OrganizationPage({ params, searchParams }: PageProps<"/organizations/[organizationId]">) {
  const { organizationId } = await params;
  const query = await searchParams;
  const pageToken = textIn(query, "page");
  const path = `/organizations/${encodeURIComponent(organizationId)}`;
  const found = await asAdmin(withQuery(path, query), async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([
      unwrap(api.GET("/v1/organizations/{organizationId}", { params: { path: { organizationId } } })),
      unwrap(api.GET("/v1/organizations/{organizationId}/members", { params: { path: { organizationId }, query: { pageSize: 25, ...(pageToken && { pageToken }) } } })),
    ]));
    return loaded?.[0].organization && { organization: loaded[0].organization, ...loaded[1], admin };
  });
  if (!found) return <NotAllowed />;
  const { organization, members, nextPageToken, admin } = found;
  const isOwn = admin.organizations.some((o) => o.organizationId === organizationId);
  return (
    <Outcome key={organizationId}>
      <BackLink href="/organizations">Organizations</BackLink>
      <PageHeader title={<Decode>{organization.name}</Decode>} action={<ButtonLink href={`${path}/invitations`}>Invitations</ButtonLink>} />
      <Card title="Details">
        <Facts facts={[["Region", regionName(organization.region)], ["Created", formatTime(organization.createTime)], ["Organization ID", organization.organizationId]]} />
        <div className="mt-4 flex flex-wrap gap-3">
          <ButtonLink href={`/rules?organization=${organizationId}`} variant="secondary">Rules</ButtonLink>
          <ButtonLink href={`/groups?organization=${organizationId}`} variant="secondary">Groups</ButtonLink>
          <ButtonLink href={`/audit?organization=${organizationId}`} variant="secondary">Audit log</ButtonLink>
        </div>
      </Card>
      <Card title={organization.memberCount === 1 ? "1 member" : `${organization.memberCount} members`}>
        {!isOwn && <Notice>You are not an administrator of this organization. You can make a member its administrator. Everything else about members is up to its administrators.</Notice>}
        {members.length === 0 && <Empty icon="people">{pageToken ? "There is nobody on this page." : "Nobody is a member yet. Invite the first ones."}</Empty>}
        {members.length > 0 && (
          <Table
            label="Members" columns={["Name", "Role", "Joined", "Actions"]}
            rows={members.map(({ profile, role, joinTime }) => {
              const accountId = profile?.accountId ?? "";
              const isMe = accountId === admin.accountId;
              const name = profile?.displayName || "No name";
              const isAdmin = role === "ORGANIZATION_ROLE_ADMIN";
              return {
                key: accountId,
                cells: [
                  <Person key="name" accountId={accountId} name={isMe ? `${name} (you)` : name} />, isAdmin ? "Administrator" : "Member", formatTime(joinTime),
                  <MemberActions key="actions" organizationId={organizationId} organization={organization.name} accountId={accountId} name={name} isAdmin={isAdmin} isMe={isMe} isOwn={isOwn} />,
                ],
              };
            })}
          />
        )}
        <Pagination path={path} current={pageToken || undefined} next={nextPageToken} />
      </Card>
      <Card title="Name"><Rename key={organization.name} organizationId={organizationId} name={organization.name} /></Card>
    </Outcome>
  );
}
