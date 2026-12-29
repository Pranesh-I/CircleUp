import type { Metadata } from "next";
import { Icon } from "@/components/icon";
import { GroupCards } from "@/components/group-cards";
import { Button, ButtonLink, Card, Field, PageHeader, Pagination } from "@/components/ui";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { colourOf } from "@/lib/colours";
import { countMembers, describeGroupStatus } from "@/lib/format";
import { inMyOrder } from "@/server/look";
import { asMember } from "@/server/member";
import { picturesOf } from "@/server/pictures";
import { loadUnread } from "@/server/unread";
import { PendingInvitation } from "./pending-invitation";

export const metadata: Metadata = { title: "All groups" };

/** The API cannot search. So all of this person's groups are read, up to 500. */
async function search(api: ApiClient, text: string) {
  const groups: Schemas["Group"][] = [];
  let pageToken = "";
  for (let i = 0; i < 10 && (i === 0 || pageToken); i += 1) {
    const page = await unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 50, pageToken: pageToken || undefined } } }));
    groups.push(...page.groups);
    pageToken = page.nextPageToken;
  }
  const wanted = text.toLocaleLowerCase();
  return { groups: groups.filter(({ name, description }) => `${name}\n${description}`.toLocaleLowerCase().includes(wanted)), nextPageToken: "" };
}

export default async function GroupsPage({ searchParams }: PageProps<"/groups">) {
  const { page, q } = await searchParams;
  const text = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const pageToken = typeof page === "string" ? page : undefined;
  const [{ groups, nextPageToken }, mine, unread] = await asMember("/groups", (api) => Promise.all([
    text ? search(api, text) : unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 20, pageToken } } })),
    // Sent to one of this person's verified addresses. The groups are shown even if this fails.
    pageToken || text ? undefined : unwrap(api.GET("/v1/invitations", { params: { query: { pageSize: 20 } } })).catch(() => undefined),
    loadUnread(api),
  ]));
  return (
    <>
      <PageHeader title="All groups" action={<ButtonLink href="/groups/new"><Icon name="plus" />Create a group</ButtonLink>} />
      {mine && mine.invitations.length > 0 && (
        <Card title="Invitations for you">
          <ul className="divide-y divide-line">
            {mine.invitations.map((invitation) => <PendingInvitation key={invitation.invitationId} invitation={invitation} />)}
          </ul>
        </Card>
      )}
      {(groups.length > 0 || text) && (
        <form action="/groups" role="search" className="mb-1 flex max-w-lg flex-wrap items-end gap-x-3">
          <div className="min-w-0 flex-1 basis-56"><Field name="q" type="search" label="Search your groups" maxLength={100} defaultValue={text} /></div>
          <div className="mb-4 flex gap-3"><Button type="submit" variant="secondary">Search</Button>{text && <ButtonLink href="/groups" variant="secondary">Show all</ButtonLink>}</div>
        </form>
      )}
      {groups.length === 0 ? (
        <Card><p className="text-muted">{text ? `No group matches “${text}”.` : "You are not in a group yet. Create one, or open an invitation link that somebody sent you."}</p></Card>
      ) : (
        <GroupCards
          canMove={!text && !pageToken && groups.length > 1}
          groups={(text || pageToken ? groups : await inMyOrder(groups)).map((group) => ({
            groupId: group.groupId, name: group.name, description: group.description, colour: colourOf(group), members: countMembers(group.memberCount), ...picturesOf(group), unread: unread.get(group.groupId),
            status: group.status === "GROUP_STATUS_ACTIVE" ? undefined : describeGroupStatus(group.status).label,
          }))}
        />
      )}
      <Pagination path="/groups" current={pageToken} next={nextPageToken} />
    </>
  );
}
