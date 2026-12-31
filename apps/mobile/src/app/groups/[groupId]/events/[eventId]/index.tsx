import { useLocalSearchParams } from "expo-router";
import { Linking, View } from "react-native";
import { api } from "@/auth";
import { EventControls } from "@/events/controls";
import { CircleDay } from "@/events/day";
import { loadEventWithAnswers } from "@/events/load";
import { ANSWERS, CLOSED, describeStart, directions, eventLabel, isOpen } from "@/events/status";
import { describeTimes } from "@/events/time";
import { isRefusal } from "@/expenses/pages";
import { Choice, Problem, Screen } from "@/expenses/parts";
import { ReportButton } from "@/groups/report-button";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { describeReminder } from "@/lib/event-time";
import { UNKNOWN } from "@/lib/people";
import { Button, ErrorNote, Loading, Note, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Others leave and arrive while this page is open. */
const LOOK_EVERY_MS = 12_000;

export default function Event() {
  const { groupId, eventId } = useLocalSearchParams<{ groupId: string; eventId: string }>();
  const { data, error, reload } = useData(`${groupId} ${eventId}`, () => loadEventWithAnswers(api, groupId, eventId), LOOK_EVERY_MS);
  // Pending until the page shows the new answer. After a refusal the page is probably out of date.
  const answer = useAction(async (chosen: Schemas["RsvpAnswer"], key) => {
    try {
      await unwrap(api.PUT("/v1/groups/{groupId}/events/{eventId}/rsvp", { params: { path: { groupId, eventId }, header: withKey(key) }, body: { answer: chosen } }));
    } catch (failure) {
      if (isRefusal(failure)) await reload();
      throw failure;
    }
    await reload();
  });
  const event = data?.event;
  const place = event?.place;
  const label = event && eventLabel(event.status);
  const nameOf = (id: string) => (id === data?.me.accountId ? `${data.me.displayName} (you)` : data?.names[id] || UNKNOWN);
  return (
    <Screen title="Event" reload={reload}>
      <Problem error={error} messages={CLOSED} onRetry={reload} />
      {!data && !error && <Loading />}
      {event && (
        <>
          <Text kind="title">{event.title}</Text>
          {label && <Note tone={event.status === "EVENT_STATUS_CANCELLED" ? "warn" : "info"}>{label}</Note>}
          <Text>{describeTimes(event)}</Text>
          {event.description ? <Text>{event.description}</Text> : null}
          <CircleDay
            groupId={groupId} groupName={data.groupName} event={event} day={data.day} me={data.me.accountId} nameOf={nameOf} coming={data.coming} isActive={data.isActive} reload={reload}
          />
          <View>
            {place && (
              <Row
                title="Place"
                extra={[place.name, place.address, place.latitude !== undefined && place.longitude !== undefined && `Position: ${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`].filter(Boolean).join("\n")}
              />
            )}
            {/* Android asks which map app to use. Only that one learns where the event is. */}
            {place && <Button kind="ordinary" icon="map" label="Directions" onPress={() => void Linking.openURL(directions(place)).catch(() => undefined)} />}
            {event.status === "EVENT_STATUS_SCHEDULED" && (
              <>
                <Row title="At the start" extra={describeStart(event)} />
                <Row title="Reminders" extra={event.reminderMinutesBefore.map(describeReminder).join(", ") || "None"} />
              </>
            )}
            <Row title="Planned by" extra={event.creatorAccountId ? nameOf(event.creatorAccountId) : "Somebody who has deleted their account"} />
          </View>

          <Text kind="heading">Answers</Text>
          <ErrorNote error={answer.error} messages={{ EVENT_NOT_OPEN: "Your answer was not saved. This event was cancelled or is over." }} />
          {data.canAnswer && (
            <View accessibilityRole="radiogroup" accessibilityLabel="Are you coming?">
              <Text kind="label">Are you coming?</Text>
              {ANSWERS.map(([value, text]) => <Choice key={value} isOne label={text} isChosen={event.myRsvp === value} onPress={() => { if (event.myRsvp !== value) void answer.run(value); }} />)}
              {answer.isPending && <Loading label="Saving" />}
            </View>
          )}
          {isOpen(event.status) && !data.isActive && <Note>Events can be answered and changed while the group is active.</Note>}
          <View>{data.answers.map(({ text, people }) => <Row key={text} title={`${text} (${people.length})`} extra={people.map(nameOf).join(", ")} />)}</View>
          {data.canCancel && <EventControls groupId={groupId} event={event} canChange={data.canChange} reload={reload} />}
          {event.creatorAccountId !== data.me.accountId && <ReportButton title={`Report “${event.title}”`} spoken="Report this event" subject="EVENT" subjectId={eventId} groupId={groupId} />}
        </>
      )}
    </Screen>
  );
}
