import { useRouter } from "expo-router";
import { Share, View } from "react-native";
import type { Schemas } from "@/lib/api/client";
import { knownZone } from "@/lib/event-time";
import { formatMoney } from "@/lib/money";
import { storageOrigin } from "@/photos/config";
import { Thumbnail } from "@/photos/thumbnail";
import { Button, Card, Row, Text } from "@/ui/parts";
import { display, useColours } from "@/ui/theme";
import { spotOf, type Story, tellStory, totalOf } from "./circle-day";
import type { Day } from "./load";
import { OnTheWay } from "./on-the-way";

const MOST_PHOTOS = 6;

/** Circle Day: the whole day of an event on its own page, from setting off to the story afterwards. */
export function CircleDay({ groupId, groupName, event, day, me, nameOf, coming, isActive, reload }: {
  groupId: string; groupName: string; event: Schemas["Event"]; day: Day; me: string; nameOf: (accountId: string) => string; coming: number; isActive: boolean; reload: () => Promise<void>;
}) {
  const router = useRouter();
  const { phase, journeys, photos, book } = day;
  if (!phase) return null;
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: knownZone(event.timeZone) }).format(new Date(event.startTime ?? ""));
  const spent = book && totalOf(book.expenses);
  const story = phase === "over" ? tellStory({
    title: event.title, date, coming, photos: photos?.length ?? 0, spent,
    arrived: journeys.filter((one) => one.step === "JOURNEY_STEP_ARRIVED").map((one) => nameOf(one.accountId)),
  }) : undefined;
  return (
    <>
      {story && <StoryCard title={event.title} date={date} story={story} />}
      {(phase === "open" || journeys.length > 0) && (
        <OnTheWay
          title={phase === "over" ? "Who was there" : "On the way"} groupId={groupId} groupName={groupName} eventId={event.eventId} me={me} nameOf={nameOf} journeys={journeys}
          spot={spotOf(event.place)} placeName={event.place?.name ?? ""} canGo={phase === "open" && isActive} reload={reload}
        />
      )}
      {phase === "before" && (
        <Card>
          <Text kind="heading">Circle Day</Text>
          <Text kind="extra">On the day of the event, this page shows who is on the way and collects your photos and expenses. Afterwards it tells the story of the day.</Text>
        </Card>
      )}
      {photos && !!storageOrigin && (
        <Card>
          <Text kind="heading">{photos.length ? `Photos of the day (${photos.length})` : "Photos of the day"}</Text>
          {photos.length === 0 ? <Text kind="extra">Photos that anybody adds to this group around the event appear here by themselves, also until a day after it.</Text> : (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {photos.slice(0, MOST_PHOTOS).map((photo, place) => (
                <Thumbnail
                  key={photo.photoId} photo={photo} place={place} uploader={nameOf(photo.uploaderAccountId)}
                  onOpen={() => router.push({ pathname: "/groups/[groupId]/photos/[photoId]", params: { groupId, photoId: photo.photoId } })}
                />
              ))}
            </View>
          )}
          {photos.length > MOST_PHOTOS && <Button kind="ordinary" label="See all in the album" onPress={() => router.push({ pathname: "/groups/[groupId]/photos", params: { groupId } })} />}
          {isActive && <Button kind="ordinary" icon="add" label="Add photos" onPress={() => router.push({ pathname: "/groups/[groupId]/photos/add", params: { groupId } })} />}
        </Card>
      )}
      {book && (
        <Card>
          <Text kind="heading">{spent ? `Expenses of the day: ${spent}` : "Expenses of the day"}</Text>
          {book.expenses.length === 0 && <Text kind="extra">Expenses with the date of the event appear here by themselves.</Text>}
          {book.expenses.map((one) => (
            <Row
              key={one.expenseId} title={one.description} extra={`${formatMoney(one.amountMinor, one.currencyCode)}\n${nameOf(one.payerAccountId)} paid`}
              onPress={() => router.push({ pathname: "/groups/[groupId]/expenses/[expenseId]", params: { groupId, expenseId: one.expenseId } })}
            />
          ))}
          {book.expenses.length > 0 && (
            <>
              <Text kind="label">Who owes whom in this group</Text>
              {/* Payments settle the debts of a group, not those of one day. */}
              <Text kind="extra">{book.debts.length ? "Everything that is open, also from other days." : "Everybody is even."}</Text>
              {book.debts.map((debt) => <Text key={`${debt.debtorAccountId} ${debt.creditorAccountId}`}>{`${nameOf(debt.debtorAccountId)} → ${nameOf(debt.creditorAccountId)}: ${formatMoney(debt.amountMinor, book.currencyCode)}`}</Text>)}
            </>
          )}
          {isActive && <Button kind="ordinary" icon="add" label="Add an expense" onPress={() => router.push({ pathname: "/groups/[groupId]/expenses/new", params: { groupId } })} />}
          {book.debts.length > 0 && <Button kind="ordinary" label="Settle up" onPress={() => router.push({ pathname: "/groups/[groupId]/expenses", params: { groupId } })} />}
        </Card>
      )}
    </>
  );
}

/** What is left of the day, in one card. Nothing leaves CircleUp unless somebody shares it. */
function StoryCard({ title, date, story }: { title: string; date: string; story: Story }) {
  const colours = useColours();
  const ink = { color: colours.onFill };
  return (
    <View accessibilityLabel="The story of the day" style={{ borderRadius: 22, padding: 20, gap: 12, backgroundColor: colours.fill }}>
      <Text kind="label" style={ink}>Circle Day, {date}</Text>
      <Text kind="title" style={[ink, { fontFamily: display }]}>{title}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 28, rowGap: 12 }}>
        {story.facts.map(({ value, label }) => (
          <View key={label} accessible>
            <Text kind="title" style={ink}>{value}</Text>
            <Text style={ink}>{label}</Text>
          </View>
        ))}
      </View>
      {story.first && <Text kind="label" style={ink}>{story.first}</Text>}
      <Button kind="ordinary" icon="share" label="Share the story" onPress={() => void Share.share({ message: story.text }).catch(() => undefined)} />
    </View>
  );
}
