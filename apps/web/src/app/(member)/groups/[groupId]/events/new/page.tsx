import type { Metadata } from "next";
import { BackLink, Card, Notice, PageHeader } from "@/components/ui";
import { type ApiClient, unwrap } from "@/lib/api/client";
import { timeZones } from "@/lib/event-time";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { allPages } from "@/server/pages";
import { EventForm } from "../event-form";

export const metadata: Metadata = { title: "Plan an event" };

/** The closed poll with the option that won. Undefined when it cannot become an event any more. */
async function pollFor(api: ApiClient, groupId: string, pollId: string, optionId: string) {
  const polls = await allPages(async (pageToken) => {
    const { polls: items, nextPageToken: next } = await unwrap(api.GET("/v1/groups/{groupId}/polls", { params: { path: { groupId }, query: { pageSize: 100, pageToken } } }));
    return { items, next };
  });
  const poll = polls.find((one) => one.pollId === pollId);
  const option = poll?.options.find((one) => one.optionId === optionId);
  return poll?.closed && !poll.eventId && option ? { pollId, title: option.text, description: poll.question } : undefined;
}

export default async function NewEventPage({ params, searchParams }: PageProps<"/groups/[groupId]/events/new">) {
  const { groupId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/events`;
  const { poll, option } = await searchParams;
  const isFromPoll = typeof poll === "string" && typeof option === "string";
  const [{ group }, from] = await asMember(`${back}/new`, (api) => Promise.all([
    unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
    isFromPoll ? pollFor(api, groupId, poll, option).catch(() => undefined) : undefined,
  ]));
  return (
    <>
      <BackLink href={back}>Back to events</BackLink>
      <PageHeader title="Plan an event" />
      {from && <Notice>This event comes from the poll “{from.description}”. Choose when it starts.</Notice>}
      {isFromPoll && !from && <Notice>This poll cannot become an event any more. You can plan one without it.</Notice>}
      {group?.status === "GROUP_STATUS_ACTIVE" ? <EventForm hasCalls={!!config().livekitOrigin} hasMap={!!config().mapOrigin} groupId={groupId} zones={timeZones()} from={from} /> : <Card>Events can be planned while the group is active.</Card>}
    </>
  );
}
