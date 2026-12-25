import type { Metadata } from "next";
import Link from "@/components/link";
import { Badge, ButtonLink, Card, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { countMembers, describeGroupStatus, formatTime } from "@/lib/format";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { LeaveGroup } from "./leave-group";
import { MemberList } from "./member-list";

export const metadata: Metadata = { title: "Group" };

export default async function GroupPage({ params, searchParams }: PageProps<"/groups/[groupId]">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { me, group, members, nextPageToken, names } = await asMember(path, async (api) => {
    const inGroup = { params: { path: { groupId } } };
    const [account, details, list] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", inGroup)),
      unwrap(api.GET("/v1/groups/{groupId}/members", { params: { ...inGroup.params, query: { pageSize: 50, pageToken } } })),
    ]);
    if (!account.account || !details.group) throw new Error("the API returned no group or account");
    return { me: account.account, group: details.group, ...list, names: await loadNames(api, list.members.map((m) => m.accountId)) };
  });
  const { label, explanation } = describeGroupStatus(group.status);
  const isOwner = group.ownerAccountId === me.accountId;
  const canManage = isOwner && group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";

  return (
    <>
      <p className="mb-3"><Link href="/groups" className="text-accent underline">All groups</Link></p>
      <PageHeader title={group.name} action={canManage && <ButtonLink href={`${path}/invitations`}>Invite people</ButtonLink>}>
        {group.description}
      </PageHeader>
      <p className="mb-4 flex flex-wrap items-center gap-3 text-muted"><Badge>{label}</Badge>{countMembers(group.memberCount)}</p>
      {explanation && <Notice>{explanation}</Notice>}
      <nav aria-label="In this group" className="mb-6 flex flex-wrap gap-3">
        <ButtonLink href={`${path}/photos`} variant="secondary">Photos</ButtonLink>
        <ButtonLink href={`${path}/expenses`} variant="secondary">Expenses</ButtonLink>
        <ButtonLink href={`${path}/events`} variant="secondary">Events</ButtonLink>
        <ButtonLink href={`${path}/location`} variant="secondary">Map</ButtonLink>
      </nav>
      <Card title="Members">
        {!names && <Notice>Names are temporarily unavailable.</Notice>}
        <MemberList
          groupId={group.groupId} groupName={group.name} canManage={canManage}
          members={members.map((member) => ({
            accountId: member.accountId,
            name: member.accountId === me.accountId ? me.displayName : names?.get(member.accountId) || "Unknown member",
            joined: formatTime(member.joinTime),
            isMe: member.accountId === me.accountId,
            isOwner: member.role === "MEMBER_ROLE_OWNER",
          }))}
        />
        <Pagination path={path} current={pageToken} next={nextPageToken} />
      </Card>
      <Card title="Leave this group">
        <LeaveGroup groupId={group.groupId} groupName={group.name} isOwner={isOwner} isAlone={group.memberCount <= 1} canTransfer={canManage} />
      </Card>
    </>
  );
}
