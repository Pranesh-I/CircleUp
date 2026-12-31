import type { Metadata } from "next";
import { BackLink, Badge, Card, Columns, Notice, PageHeader } from "@/components/ui";
import { ReportButton } from "@/components/report-button";
import { unwrap } from "@/lib/api/client";
import { currentName, describeReminder, formatEventTime } from "@/lib/event-time";
import { spotOf } from "@/lib/circle-day";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { allMembers, allPages } from "@/server/pages";
import { openOr } from "@/server/closed";
import { ANSWERS, eventLabel, isOpen } from "../status";
import { YourTime } from "../your-time";
import { Answer } from "./answer";
import { EventControls } from "./controls";
import { CircleDay } from "./day";
import { loadEvent } from "./load";
import { loadDay } from "./load-day";

export const metadata: Metadata = { title: "Event" };

export default async function EventPage({ params }: PageProps<"/groups/[groupId]/events/[eventId]">) {
  const { groupId, eventId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/events`;
  const path = `${back}/${encodeURIComponent(eventId)}`;
  const { me, event, groupName, isActive, canAnswer, canCancel, canChange } = await loadEvent(path, groupId, eventId);
  const { rsvps, members, names, day } = await asMember(path, (api) => openOr(back, async () => {
    const [rsvps, members, day] = await Promise.all([
      allPages(async (pageToken) => {
        const list = await unwrap(api.GET("/v1/groups/{groupId}/events/{eventId}/rsvps", { params: { path: { groupId, eventId }, query: { pageSize: 100, pageToken } } }));
        return { items: list.rsvps, next: list.nextPageToken };
      }),
      allMembers(api, groupId),
      loadDay(api, groupId, event),
    ]);
    const others = [
      event.creatorAccountId, ...(day.photos ?? []).map((photo) => photo.uploaderAccountId), ...(day.book?.expenses ?? []).map((one) => one.payerAccountId),
      ...(day.book?.debts ?? []).flatMap((debt) => [debt.debtorAccountId, debt.creditorAccountId]),
    ];
    return { rsvps, members, day, names: await loadNames(api, [...members.map((m) => m.accountId), ...others].filter(Boolean)) };
  }));
  const nameOf = (id: string) => (id === me.accountId ? `${me.displayName} (you)` : names?.get(id) || "Unknown member");
  const label = eventLabel(event.status);
  const { place } = event;
  const spot = spotOf(place);
  const silent = members.filter((m) => !rsvps.some((r) => r.accountId === m.accountId));
  const answers = [...ANSWERS.map(([value, text]) => ({ text, people: rsvps.filter((r) => r.answer === value) })), { text: "No answer yet", people: silent }];

  return (
    <>
      <BackLink href={back}>Back to events</BackLink>
      <PageHeader title={event.title} action={label && <Badge>{label}</Badge>}>
        <p>{formatEventTime(event.startTime, event.endTime, event.timeZone)} ({currentName(event.timeZone)})</p>
        <YourTime start={event.startTime} end={event.endTime} zone={event.timeZone} />
      </PageHeader>
      <CircleDay
        groupId={groupId} groupName={groupName} event={event} day={day} me={me.accountId} isActive={isActive} hasMap={!!config().mapOrigin} hasPhotos={!!config().storageOrigin}
        names={{ ...Object.fromEntries(names ?? []), [me.accountId]: `${me.displayName} (you)` }} coming={rsvps.filter((r) => r.answer === "RSVP_ANSWER_YES").length}
      />
      <Columns side={(
        <Card title="Details">
        {event.description && <p className="mb-4 break-words whitespace-pre-wrap">{event.description}</p>}
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
          {place && (
            <>
              <dt className="text-muted">Place</dt>
              <dd className="min-w-0 break-words">
                {place.name && <p>{place.name}</p>}
                {place.address && <p>{place.address}</p>}
                {spot && <p className="text-sm text-muted">Position: {spot.latitude.toFixed(5)}, {spot.longitude.toFixed(5)}</p>}
                {/* Only whoever presses it tells Google Maps where the event is. */}
                <a href={`https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination: spot ? `${spot.latitude},${spot.longitude}` : [place.name, place.address].filter(Boolean).join(", ") })}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">Directions in Google Maps</a>
              </dd>
            </>
          )}
          {event.status === "EVENT_STATUS_SCHEDULED" && (
            <>
              <dt className="text-muted">At the start</dt>
              <dd>{event.startAction !== "START_ACTION_CALL" ? "Everybody is notified" : event.callKind === "CALL_KIND_VIDEO" ? "A video call starts" : "An audio call starts"}</dd>
              <dt className="text-muted">Reminders</dt>
              <dd>{event.reminderMinutesBefore.map(describeReminder).join(", ") || "None"}</dd>
            </>
          )}
          <dt className="text-muted">Planned by</dt>
          <dd className="min-w-0 break-words">{event.creatorAccountId ? nameOf(event.creatorAccountId) : "Somebody who has deleted their account"}</dd>
        </dl>
      </Card>
      )}>
      <Card title="Answers">
        {canAnswer && <Answer groupId={groupId} eventId={event.eventId} current={event.myRsvp} />}
        {isOpen(event.status) && !isActive && <Notice>Events can be answered and changed while the group is active.</Notice>}
        {!names && <Notice>Names are temporarily unavailable.</Notice>}
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
          {answers.filter(({ people }) => people.length).map(({ text, people }) => (
            <div key={text} className="contents">
              <dt className="text-muted">{text} ({people.length})</dt>
              <dd className="min-w-0 break-words">{people.map((p) => nameOf(p.accountId)).join(", ")}</dd>
            </div>
          ))}
        </dl>
      </Card>
      </Columns>
      {canCancel && <EventControls groupId={groupId} event={event} canChange={canChange} hasCalls={!!config().livekitOrigin} />}
      {event.creatorAccountId !== me.accountId && <div className="mt-3"><ReportButton title={`Report “${event.title}”`} accessibleLabel="Report this event" subject="EVENT" subjectId={event.eventId} groupId={groupId} /></div>}
    </>
  );
}
