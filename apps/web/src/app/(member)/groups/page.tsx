import type { Metadata } from "next";
import Link from "@/components/link";
import { Badge, ButtonLink, Card, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { countMembers, describeGroupStatus } from "@/lib/format";
import { asMember } from "@/server/member";
import { PendingInvitation } from "./pending-invitation";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage({ searchParams }: PageProps<"/groups">) {
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const [{ groups, nextPageToken }, mine] = await asMember("/groups", (api) => Promise.all([
    unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 20, pageToken } } })),
    // Sent to one of this person's verified addresses. The groups are shown even if this fails.
    pageToken ? undefined : unwrap(api.GET("/v1/invitations", { params: { query: { pageSize: 20 } } })).catch(() => undefined),
  ]));
  return (
    <>
      <PageHeader title="Your groups" action={<ButtonLink href="/groups/new">Create a group</ButtonLink>} />
      {mine && mine.invitations.length > 0 && (
        <Card title="Invitations for you">
          <ul className="divide-y divide-line">
            {mine.invitations.map((invitation) => <PendingInvitation key={invitation.invitationId} invitation={invitation} />)}
          </ul>
        </Card>
      )}
      {groups.length === 0 ? (
        <Card><p className="text-muted">You are not in a group yet. Create one, or open an invitation link that somebody sent you.</p></Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {groups.map((group) => (
            <li key={group.groupId} className="relative rounded-lg border border-line bg-surface p-5 hover:bg-tint">
              <h2 className="text-lg font-semibold break-words">
                {/* The link covers the whole card. */}
                <Link href={`/groups/${group.groupId}`} className="after:absolute after:inset-0">{group.name}</Link>
              </h2>
              {group.description && <p className="mt-1 line-clamp-2 break-words text-muted">{group.description}</p>}
              <p className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted">
                <Badge>{describeGroupStatus(group.status).label}</Badge>
                {countMembers(group.memberCount)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pagination path="/groups" current={pageToken} next={nextPageToken} />
    </>
  );
}
