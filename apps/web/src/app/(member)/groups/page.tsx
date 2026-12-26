import type { Metadata } from "next";
import { Icon } from "@/components/icon";
import Link from "@/components/link";
import { GroupBanner, GroupCircle } from "@/components/group-circle";
import { Button, ButtonLink, Badge, Card, Field, PageHeader, Pagination } from "@/components/ui";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { colourOf } from "@/lib/colours";
import { countMembers, describeGroupStatus } from "@/lib/format";
import { asMember } from "@/server/member";
import { picturesOf } from "@/server/pictures";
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
  const [{ groups, nextPageToken }, mine] = await asMember("/groups", (api) => Promise.all([
    text ? search(api, text) : unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 20, pageToken } } })),
    // Sent to one of this person's verified addresses. The groups are shown even if this fails.
    pageToken || text ? undefined : unwrap(api.GET("/v1/invitations", { params: { query: { pageSize: 20 } } })).catch(() => undefined),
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
        <ul className="grid gap-5">
          {groups.map((group) => (
            <li key={group.groupId} className={`group-card colour-${colourOf(group)}`}>
              <GroupBanner picture={picturesOf(group).banner} />
              <GroupCircle name={group.name} colour={colourOf(group)} picture={picturesOf(group).picture} />
              <div className="group-card-text">
                {/* The link covers the whole card. */}
                <h2><Link href={`/groups/${group.groupId}/chat`} className="after:absolute after:inset-0">{group.name}</Link></h2>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                  {group.status !== "GROUP_STATUS_ACTIVE" && <Badge>{describeGroupStatus(group.status).label}</Badge>}
                  {countMembers(group.memberCount)}
                </p>
                {group.description && <p className="line-clamp-2 basis-full break-words">{group.description}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination path="/groups" current={pageToken} next={nextPageToken} />
    </>
  );
}
