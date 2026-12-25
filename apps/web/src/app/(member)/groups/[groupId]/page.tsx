import type { Metadata } from "next";
import { Icon } from "@/components/icon";
import Link from "@/components/link";
import { OpenCall } from "@/components/open-call";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { BackLink, Badge, ButtonLink, Card, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { countMembers, describeGroupStatus, formatTime } from "@/lib/format";
import { isOver } from "@/lib/calls";
import { groupPages } from "@/lib/group-pages";
import { config } from "@/server/config";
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
  const hasCalls = !!config().livekitOrigin;
  const { me, group, members, nextPageToken, names, call } = await asMember(path, async (api) => {
    const inGroup = { params: { path: { groupId } } };
    const [account, details, list, call] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", inGroup)),
      unwrap(api.GET("/v1/groups/{groupId}/members", { params: { ...inGroup.params, query: { pageSize: 50, pageToken } } })),
      // The open call is the newest one. Without an answer, the group is still worth showing.
      hasCalls ? unwrap(api.GET("/v1/groups/{groupId}/calls", { params: { ...inGroup.params, query: { pageSize: 1 } } })).then(({ calls: [newest] }) => (newest && !isOver(newest) ? newest : undefined), () => undefined) : undefined,
    ]);
    if (!account.account || !details.group) throw new Error("the API returned no group or account");
    return { me: account.account, group: details.group, ...list, call, names: await loadNames(api, [...list.members, ...(call?.participants ?? [])].map((m) => m.accountId).concat(call?.initiatorAccountId || [])) };
  });
  const { label, explanation } = describeGroupStatus(group.status);
  const isOwner = group.ownerAccountId === me.accountId;
  const canManage = isOwner && group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";

  return (
    <>
      <BackLink href="/groups">All groups</BackLink>
      <PageHeader title={group.name} action={canManage && <ButtonLink href={`${path}/invitations`}>Invite people</ButtonLink>}>
        {group.description}
      </PageHeader>
      <p className="mb-4 flex flex-wrap items-center gap-3 text-muted"><Badge>{label}</Badge>{countMembers(group.memberCount)}</p>
      {explanation && <Notice>{explanation}</Notice>}
      {hasCalls && <RefreshOnReturn />}
      {call && <OpenCall call={call} me={me.accountId} names={names} />}
      {/* On a wide screen the sidebar leads there. */}
      <nav aria-label="In this group" className="mb-6 lg:hidden">
        <ul className="divide-y divide-line border-y border-line">
          {groupPages(hasCalls).map(([page, label, icon]) => (
            <li key={page}>
              <Link href={`${path}/${page}`} className="flex min-h-13 items-center gap-4 font-medium hover:bg-tint">
                <span className="text-accent"><Icon name={icon} /></span><span className="flex-1">{label}</span><span className="text-muted"><Icon name="next" /></span>
              </Link>
            </li>
          ))}
        </ul>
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
