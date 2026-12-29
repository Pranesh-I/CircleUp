import { useLocalSearchParams } from "expo-router";
import { api } from "@/auth";
import { EventForm } from "@/events/event-form";
import { loadEvent } from "@/events/load";
import { CLOSED } from "@/events/status";
import { Problem, Screen } from "@/expenses/parts";
import { useFormData } from "@/expenses/use-form-data";
import { ErrorNote, Loading, Note, Text } from "@/ui/parts";

export default function EditEvent() {
  const { groupId, eventId } = useLocalSearchParams<{ groupId: string; eventId: string }>();
  const { data, turn, error, reload, startAgain, isStarting, startError } = useFormData(`${groupId} ${eventId}`, () => loadEvent(api, groupId, eventId));
  return (
    <Screen title="Change an event">
      <Problem error={error} messages={CLOSED} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && !data.canChange && (
        <Note>This event cannot be changed. Only the person who planned it and the group’s owner can do that, until it is cancelled or over, and while the group is active.</Note>
      )}
      {data?.canChange && (
        <>
          <Text kind="extra">If the time, the place or the start changes, everybody who answered yes or maybe is told.</Text>
          <EventForm key={turn} groupId={groupId} event={data.event} onStartAgain={startAgain} isStarting={isStarting} />
        </>
      )}
      <ErrorNote error={startError} messages={CLOSED} />
    </Screen>
  );
}
