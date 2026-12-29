import type { Metadata } from "next";
import { Icon } from "@/components/icon";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { BackLink, ButtonLink, Card, Empty, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { closedReason } from "@/server/closed";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { PollCard } from "./poll-card";

export const metadata: Metadata = { title: "Polls" };

export default async function PollsPage({ params, searchParams }: PageProps<"/groups/[groupId]/events/polls">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const events = `/groups/${encodeURIComponent(groupId)}/events`;
  const path = `${events}/polls`;
  const { me, group, list, names } = await asMember(path, async (api) => {
    const inGroup = { path: { groupId } };
    const [{ account }, { group }, list] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup })),
      unwrap(api.GET("/v1/groups/{groupId}/polls", { params: { ...inGroup, query: { pageSize: 20, pageToken } } })).catch((error: unknown) => {
        const reason = closedReason(error);
        if (reason) return reason;
        throw error;
      }),
    ]);
    if (!account || !group) throw new Error("the API returned no group or account");
    return { me: account.accountId, group, list, names: typeof list === "string" ? undefined : await loadNames(api, list.polls.map((poll) => poll.creatorAccountId).filter(Boolean)) };
  });
  const isShown = typeof list !== "string";
  const isActive = group.status === "GROUP_STATUS_ACTIVE";
  return (
    <>
      <BackLink href={events}>Back to events</BackLink>
      <PageHeader title="Polls" action={isShown && isActive && <ButtonLink href={`${path}/new`}><Icon name="plus" />Ask the group</ButtonLink>}>
        Everybody has one vote. The winner can become an event.
      </PageHeader>
      {!isShown ? <Notice>{list === "FEATURE_DISABLED" ? "Events are switched off for this group." : "The polls of this group cannot be opened in its current state."}</Notice> : (
        <>
          <RefreshOnReturn />
          {!isActive && <Notice>You can ask and vote while the group is active.</Notice>}
          {list.polls.length === 0 && <Card><Empty icon="poll">{pageToken ? "There are no polls on this page." : "Nobody has asked anything yet."}</Empty></Card>}
          {list.polls.map((poll) => (
            <PollCard
              key={poll.pollId} poll={poll} creator={poll.creatorAccountId === me ? "you" : names?.get(poll.creatorAccountId) || "a former member"}
              canVote={isActive} canManage={poll.creatorAccountId === me || group.ownerAccountId === me}
            />
          ))}
          <Pagination path={path} current={pageToken} next={list.nextPageToken} />
        </>
      )}
    </>
  );
}
