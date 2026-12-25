import type { Metadata } from "next";
import { BackLink, Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { timeZones } from "@/lib/event-time";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { EventForm } from "../event-form";

export const metadata: Metadata = { title: "Plan an event" };

export default async function NewEventPage({ params }: PageProps<"/groups/[groupId]/events/new">) {
  const { groupId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/events`;
  const { group } = await asMember(`${back}/new`, (api) => unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })));
  return (
    <>
      <BackLink href={back}>Back to events</BackLink>
      <PageHeader title="Plan an event" />
      <Card>{group?.status === "GROUP_STATUS_ACTIVE" ? <EventForm hasCalls={!!config().livekitOrigin} groupId={groupId} zones={timeZones()} /> : <p>Events can be planned while the group is active.</p>}</Card>
    </>
  );
}
