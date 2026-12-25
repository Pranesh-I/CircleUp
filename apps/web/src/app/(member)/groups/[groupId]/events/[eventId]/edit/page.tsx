import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/components/link";
import { Card, PageHeader } from "@/components/ui";
import { timeZones } from "@/lib/event-time";
import { EventForm } from "../../event-form";
import { loadEvent } from "../load";

export const metadata: Metadata = { title: "Change an event" };

export default async function EditEventPage({ params }: PageProps<"/groups/[groupId]/events/[eventId]/edit">) {
  const { groupId, eventId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/events/${encodeURIComponent(eventId)}`;
  const { event, canChange } = await loadEvent(`${back}/edit`, groupId, eventId);
  if (!canChange) redirect(back);
  return (
    <>
      <p className="mb-3"><Link href={back} className="text-accent underline">Back to the event</Link></p>
      <PageHeader title="Change an event">If the time, the place or the start changes, everybody who answered yes or maybe is told.</PageHeader>
      <Card><EventForm groupId={groupId} zones={timeZones()} event={event} /></Card>
    </>
  );
}
