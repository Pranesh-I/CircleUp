import type { Metadata } from "next";
import Link from "@/components/link";
import { BackLink, Badge, ButtonLink, Card, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { comingUp, currentName, formatEventTime, monthOf } from "@/lib/event-time";
import { closedReason } from "@/server/closed";
import { asMember } from "@/server/member";
import { ANSWERS, eventLabel } from "./status";
import { YourTime } from "./your-time";

export const metadata: Metadata = { title: "Events" };

/** What is coming up, or one month. The API lists the earliest first, so "everything before now" would begin with the oldest. */
export default async function EventsPage({ params, searchParams }: PageProps<"/groups/[groupId]/events">) {
  const { groupId } = await params;
  const { page, month: chosen } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const month = typeof chosen === "string" ? monthOf(chosen) : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}/events`;
  const { group, list } = await asMember(path, async (api) => {
    const inGroup = { path: { groupId } };
    const period = month ? { startAfter: month.startAfter, startBefore: month.startBefore } : comingUp();
    const [{ group }, list] = await Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup })),
      unwrap(api.GET("/v1/groups/{groupId}/events", { params: { ...inGroup, query: { ...period, pageSize: 20, pageToken } } })).catch((error: unknown) => {
        const reason = closedReason(error);
        if (reason) return reason;
        throw error;
      }),
    ]);
    if (!group) throw new Error("the API returned no group");
    return { group, list };
  });
  const isShown = typeof list !== "string";
  const isActive = group.status === "GROUP_STATUS_ACTIVE";

  return (
    <>
      <BackLink href={`/groups/${group.groupId}`}>Back to {group.name}</BackLink>
      <PageHeader title="Events" action={isShown && isActive && <ButtonLink href={`${path}/new`}>Plan an event</ButtonLink>} />
      {!isShown ? <Notice>{list === "FEATURE_DISABLED" ? "Events are switched off for this group." : "The events of this group cannot be opened in its current state."}</Notice> : (
        <>
          {!isActive && <Notice>Events can be planned and answered while the group is active.</Notice>}
          <Card title={month ? month.name : "Coming up"}>
            {list.events.length === 0 ? <p className="text-muted">{pageToken ? "There are no events on this page." : month ? "There were no events in this month." : "Nothing is planned yet."}</p> : (
              <ul className="divide-y divide-line">
                {list.events.map((event) => {
                  const label = eventLabel(event.status);
                  const answer = ANSWERS.find(([value]) => value === event.myRsvp)?.[1];
                  return (
                    <li key={event.eventId} className="relative flex hover:bg-tint flex-wrap items-center justify-between gap-2 py-3">
                      <div className="min-w-0">
                        <Link href={`${path}/${event.eventId}`} className="font-medium break-words text-accent after:absolute after:inset-0">{event.title}</Link>
                        <p className="text-sm break-words text-muted">{formatEventTime(event.startTime, event.endTime, event.timeZone)} ({currentName(event.timeZone)})</p>
                        <YourTime start={event.startTime} end={event.endTime} zone={event.timeZone} />
                        {event.place?.name && <p className="text-sm break-words text-muted">{event.place.name}</p>}
                      </div>
                      <p className="flex flex-wrap gap-2">
                        {label && <Badge>{label}</Badge>}
                        {answer && <Badge>Your answer: {answer}</Badge>}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
            <Pagination path={path} query={typeof chosen === "string" ? { month: chosen } : undefined} current={pageToken} next={list.nextPageToken} />
          </Card>
          <nav aria-label="Months" className="flex flex-wrap gap-3">
            {month ? (
              <>
                <ButtonLink href={`${path}?month=${month.previous}`} variant="secondary">Month before</ButtonLink>
                <ButtonLink href={`${path}?month=${month.next}`} variant="secondary">Month after</ButtonLink>
                <ButtonLink href={path} variant="secondary">Coming up</ButtonLink>
              </>
            ) : <ButtonLink href={`${path}?month=${new Date().toISOString().slice(0, 7)}`} variant="secondary">Browse by month</ButtonLink>}
          </nav>
        </>
      )}
    </>
  );
}
