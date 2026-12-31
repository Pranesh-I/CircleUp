import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackLink, PageHeader } from "@/components/ui";
import { timeZones } from "@/lib/event-time";
import { EventForm } from "../../event-form";
import { loadEvent } from "../load";
import { config } from "@/server/config";

export const metadata: Metadata = { title: "Change an event" };

export default async function EditEventPage({ params }: PageProps<"/groups/[groupId]/events/[eventId]/edit">) {
  const { groupId, eventId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/events/${encodeURIComponent(eventId)}`;
  const { event, canChange } = await loadEvent(`${back}/edit`, groupId, eventId);
  if (!canChange) redirect(back);
  return (
    <>
      <BackLink href={back}>Back to the event</BackLink>
      <PageHeader title="Change an event">If the time, the place or the start changes, everybody who answered yes or maybe is told.</PageHeader>
      <EventForm hasCalls={!!config().livekitOrigin} hasMap={!!config().mapOrigin} groupId={groupId} zones={timeZones()} event={event} />
    </>
  );
}
