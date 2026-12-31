import { ButtonLink, Card } from "@/components/ui";
import { formatDate } from "@/lib/format";
import type { Schemas } from "@/lib/api/client";
import { knownZone } from "@/lib/event-time";
import { formatMoney } from "@/lib/money";
import { spotOf, tellStory, totalOf } from "@/lib/circle-day";
import { ChatPhoto } from "../../chat/chat-photo";
import type { Day } from "./load-day";
import { OnTheWay } from "./on-the-way";
import { StoryCard } from "./story";

const MOST_PHOTOS = 6;

/** Circle Day: the whole day of an event on its own page, from setting off to the story afterwards. */
export function CircleDay({ groupId, groupName, event, day, me, names, coming, isActive, hasMap, hasPhotos }: {
  groupId: string; groupName: string; event: Schemas["Event"]; day: Day; me: string; names: Record<string, string>; coming: number;
  isActive: boolean; hasMap: boolean; hasPhotos: boolean;
}) {
  const { phase, journeys, photos, book } = day;
  if (!phase) return null;
  const nameOf = (id: string) => names[id] || "Unknown member";
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const date = formatDate(event.startTime, knownZone(event.timeZone));
  const spent = book && totalOf(book.expenses);
  const story = phase === "over" ? tellStory({
    title: event.title, date, coming, photos: photos?.length ?? 0, spent,
    arrived: journeys.filter((one) => one.step === "JOURNEY_STEP_ARRIVED").map((one) => nameOf(one.accountId)),
  }) : undefined;
  return (
    <>
      {story && <StoryCard title={event.title} date={date} story={story} />}
      {(phase === "open" || journeys.length > 0) && (
        <Card title={phase === "over" ? "Who was there" : "On the way"}>
          <OnTheWay
            groupId={groupId} groupName={groupName} eventId={event.eventId} me={me} names={names} journeys={journeys} spot={spotOf(event.place)}
            placeName={event.place?.name ?? ""} hasMap={hasMap} canGo={phase === "open" && isActive}
          />
        </Card>
      )}
      {phase === "before" && <Card title="Circle Day"><p className="text-muted">On the day of the event, this page shows who is on the way and collects your photos and expenses. Afterwards it tells the story of the day.</p></Card>}
      {photos && hasPhotos && (
        <Card title={photos.length ? `Photos of the day (${photos.length})` : "Photos of the day"}>
          {photos.length === 0 ? <p className="mb-4 text-muted">Photos that anybody adds to this group around the event appear here by themselves, also until a day after it.</p> : (
            <ul className="day-photos">
              {photos.slice(0, MOST_PHOTOS).map((photo) => <li key={photo.photoId}><ChatPhoto groupId={groupId} photoId={photo.photoId} label={photo.caption || `Photo by ${nameOf(photo.uploaderAccountId)}`} /></li>)}
            </ul>
          )}
          <ButtonLink variant="secondary" href={`${path}/photos`}>{photos.length > MOST_PHOTOS ? `See all in the album` : "Add photos"}</ButtonLink>
        </Card>
      )}
      {book && (
        <Card title={spent ? `Expenses of the day: ${spent}` : "Expenses of the day"}>
          {book.expenses.length === 0 ? <p className="mb-4 text-muted">Expenses with the date of the event appear here by themselves.</p> : (
            <ul className="mb-4 divide-y divide-line">
              {book.expenses.map((one) => (
                <li key={one.expenseId} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="min-w-0 break-words">{one.description}<span className="block text-sm text-muted">{nameOf(one.payerAccountId)} paid</span></span>
                  <span>{formatMoney(one.amountMinor, one.currencyCode)}</span>
                </li>
              ))}
            </ul>
          )}
          {book.expenses.length > 0 && (
            <>
              <h3 className="font-medium">Who owes whom in this group</h3>
              {/* Payments settle the debts of a group, not those of one day. */}
              <p className="mb-2 text-sm text-muted">Everything that is open, also from other days.</p>
              {book.debts.length === 0 ? <p className="mb-4">Everybody is even.</p> : (
                <ul className="mb-4 list-disc pl-5">
                  {book.debts.map((debt) => (
                    <li key={`${debt.debtorAccountId} ${debt.creditorAccountId}`} className="py-1 break-words">
                      {nameOf(debt.debtorAccountId)} → {nameOf(debt.creditorAccountId)}: {formatMoney(debt.amountMinor, book.currencyCode)}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-3">
            {isActive && <ButtonLink variant="secondary" href={`${path}/expenses/new`}>Add an expense</ButtonLink>}
            {book.debts.length > 0 && <ButtonLink variant="secondary" href={`${path}/expenses`}>Settle up</ButtonLink>}
          </div>
        </Card>
      )}
    </>
  );
}
