import type { Metadata } from "next";
import { BackLink, Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { asMember } from "@/server/member";
import { PollForm } from "./poll-form";

export const metadata: Metadata = { title: "Ask the group" };

export default async function NewPollPage({ params }: PageProps<"/groups/[groupId]/events/polls/new">) {
  const { groupId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/events/polls`;
  const { group } = await asMember(`${back}/new`, (api) => unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })));
  return (
    <>
      <BackLink href={back}>Back to polls</BackLink>
      <PageHeader title="Ask the group" />
      <Card>{group?.status === "GROUP_STATUS_ACTIVE" ? <PollForm groupId={groupId} /> : "You can ask while the group is active."}</Card>
    </>
  );
}
