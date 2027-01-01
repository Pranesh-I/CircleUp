import type { Metadata } from "next";
import { Icon } from "@/components/icon";
import { OpenCall } from "@/components/open-call";
import { ReportButton } from "@/components/report-button";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { Badge, ButtonLink, Card, Columns, Notice, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { describeGroupStatus } from "@/lib/format";
import { isOver } from "@/lib/calls";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { LeaveGroup } from "./leave-group";
import { MemberList } from "./member-list";
import { MuteGroup } from "./mute-group";

export const metadata: Metadata = { title: "Group" };

export default async function GroupPage({ params, searchParams }: PageProps<"/groups/[groupId]">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const hasCalls = !!config().livekitOrigin;
  const { me, group, members, nextPageToken, names, call, blocked, isMuted } = await asMember(path, async (api) => {
    const inGroup = { params: { path: { groupId } } };
    const [account, details, list, call, blocked, isMuted] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", inGroup)),
      unwrap(api.GET("/v1/groups/{groupId}/members", { params: { ...inGroup.params, query: { pageSize: 50, pageToken } } })),
      // The open call is the newest one. Without an answer, the group is still worth showing.
      hasCalls ? unwrap(api.GET("/v1/groups/{groupId}/calls", { params: { ...inGroup.params, query: { pageSize: 1 } } })).then(({ calls: [newest] }) => (newest && !isOver(newest) ? newest : undefined), () => undefined) : undefined,
      // Only marks them in the list.
      unwrap(api.GET("/v1/me/blocks")).then(({ accounts }) => new Set(accounts.map(({ accountId }) => accountId)), () => new Set<string>()),
      // Without an answer, only the switch is missing.
      unwrap(api.GET("/v1/me/notification-preferences")).then(({ preferences }) => preferences?.mutedGroupIds?.includes(groupId.toLowerCase()) ?? false, () => undefined),
    ]);
    if (!account.account || !details.group) throw new Error("the API returned no group or account");
    return { me: account.account, group: details.group, ...list, call, blocked, isMuted, names: await loadNames(api, [...list.members, ...(call?.participants ?? [])].map((m) => m.accountId).concat(call?.initiatorAccountId || [])) };
  });
  const { label, explanation } = describeGroupStatus(group.status);
  const isOwner = group.ownerAccountId === me.accountId;
  const canManage = isOwner && group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";

  return (
    <>
      {/* The oval already shows the name. */}
      <h1 className="sr-only">{group.name}</h1>
      <div className="mb-5 flex flex-wrap items-center justify-center gap-3 text-center">
        <Badge>{label}</Badge>
        {group.description && <p className="max-w-prose break-words">{group.description}</p>}
      </div>
      {explanation && <Notice>{explanation}</Notice>}
      {hasCalls && <RefreshOnReturn />}
      {call && <OpenCall call={call} me={me.accountId} names={names} />}
      <Columns side={(
        <>
          {canManage && <Card title="Invite people"><p className="mb-4 text-muted">Send a link, or invite somebody by email or phone number.</p><ButtonLink href={`${path}/invitations`}><Icon name="plus" />Create an invitation</ButtonLink></Card>}
          {isMuted !== undefined && <Card title="Notifications"><MuteGroup groupId={group.groupId} isMuted={isMuted} /></Card>}
          <Card title="Leave this group">
            <LeaveGroup groupId={group.groupId} groupName={group.name} isOwner={isOwner} isAlone={group.memberCount <= 1} canTransfer={canManage} />
          </Card>
          {!isOwner && (
            <Card title="Report this group">
              <p className="mb-4 text-muted">Tell the administrators if something is wrong here.</p>
              <ReportButton title={`Report ${group.name}`} accessibleLabel="Report this group" subject="GROUP" subjectId={group.groupId} groupId={group.groupId} />
            </Card>
          )}
        </>
      )}>
      <Card title="Members">
        {!names && <Notice>Names are temporarily unavailable.</Notice>}
        <MemberList
          groupId={group.groupId} groupName={group.name} canManage={canManage}
          members={members.map((member) => ({
            accountId: member.accountId,
            name: member.accountId === me.accountId ? me.displayName : names?.get(member.accountId) || "Unknown member",
            joined: member.joinTime,
            isOnline: member.online || member.accountId === me.accountId, // Whoever reads this is here, also before the first report arrives.
            lastSeen: member.lastSeenTime,
            isMe: member.accountId === me.accountId,
            isOwner: member.role === "MEMBER_ROLE_OWNER",
            isBlocked: blocked.has(member.accountId),
          }))}
        />
        <Pagination path={path} current={pageToken} next={nextPageToken} />
      </Card>
      </Columns>
    </>
  );
}
