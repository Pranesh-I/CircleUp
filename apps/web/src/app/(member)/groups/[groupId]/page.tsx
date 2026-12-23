import type { Metadata } from "next";
import Link from "next/link";
import { Badge, ButtonLink, Card, Notice, PageHeader, Pagination } from "@/components/ui";
import { type ApiClient, unwrap } from "@/lib/api/client";
import { countMembers, describeGroupStatus, formatTime } from "@/lib/format";
import { asMember } from "@/server/member";

export const metadata: Metadata = { title: "Group" };

/** Names by account ID. The API leaves people out without a reason, so a missing name is normal. */
async function loadNames(api: ApiClient, accountIds: string[]): Promise<Map<string, string> | undefined> {
  if (accountIds.length === 0) return new Map();
  try {
    const { profiles } = await unwrap(api.GET("/v1/profiles", { params: { query: { accountIds } } }));
    return new Map(profiles.map((p) => [p.accountId, p.displayName]));
  } catch {
    return undefined; // The members are still worth showing.
  }
}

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
  const canInvite = group.ownerAccountId === me.accountId && group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";

  return (
    <>
      <p className="mb-3"><Link href="/groups" className="text-accent underline">All groups</Link></p>
      <PageHeader title={group.name} action={canInvite && <ButtonLink href={`${path}/invitations`}>Invite people</ButtonLink>}>
        {group.description}
      </PageHeader>
      <p className="mb-4 flex flex-wrap items-center gap-3 text-muted"><Badge>{label}</Badge>{countMembers(group.memberCount)}</p>
      {explanation && <Notice>{explanation}</Notice>}
      <Card title="Members">
        {!names && <Notice>Names are temporarily unavailable.</Notice>}
        <ul className="divide-y divide-line">
          {members.map((member) => (
            <li key={member.accountId} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="break-words">
                  {member.accountId === me.accountId ? `${me.displayName} (you)` : names?.get(member.accountId) || "Unknown member"}
                </p>
                <p className="text-sm text-muted">Joined {formatTime(member.joinTime)}</p>
              </div>
              {member.role === "MEMBER_ROLE_OWNER" && <Badge>Owner</Badge>}
            </li>
          ))}
        </ul>
        <Pagination path={path} current={pageToken} next={nextPageToken} />
      </Card>
    </>
  );
}
