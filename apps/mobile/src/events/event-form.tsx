import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { config } from "@/config";
import { Choice, Field, Select, WallField } from "@/expenses/parts";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { describeReminder } from "@/lib/event-time";
import { Button, ErrorNote, Note, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { type Draft, hasStarted, type Problems, readDraft, reminderChoices, startChoices, startDraft, type Wall } from "./draft";
import { MeetingPoint } from "./meeting-point";
import type { Winner } from "./polls";
import { describeTime } from "./time";
import { ZONES } from "./zones";

const zoneOption = (zone: string) => ({ value: zone, label: zone.replaceAll("_", " ") });
const zoneOptions = ZONES.map(zoneOption);

/** Plan an event, or change this one. Its props must stay the same while it is open: see useFormData. */
export function EventForm({ groupId, event, from, onStartAgain, isStarting = false }: { groupId: string; /** The poll that this new event comes from. */ from?: Winner; event?: Schemas["Event"]; onStartAgain?: () => void; isStarting?: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => ({ ...startDraft(event), ...(from && { title: from.title, description: from.question }) }));
  const [problems, setProblems] = useState<Problems>({});
  const [isSaved, setSaved] = useState(false);
  const change = (part: Partial<Draft>) => setDraft((before) => ({ ...before, ...part }));

  const create = useAction((body: Schemas["CreateEventBody"], key) => unwrap(
    api.POST("/v1/groups/{groupId}/events", { params: { path: { groupId }, header: withKey(key) }, body }),
  ));
  const update = useAction((body: Schemas["UpdateEventBody"], key) => unwrap(
    api.PATCH("/v1/groups/{groupId}/events/{eventId}", { params: { path: { groupId, eventId: event!.eventId }, header: withKey(key) }, body }),
  ));
  const open = (eventId: string | undefined) => {
    setSaved(true); // Stays busy while the next page opens, so that a second press plans nothing.
    if (event && router.canGoBack()) router.back();
    else if (eventId) router.replace({ pathname: "/groups/[groupId]/events/[eventId]", params: { groupId, eventId } });
    else router.replace({ pathname: "/groups/[groupId]/events", params: { groupId } });
  };
  const submit = () => {
    const read = readDraft(draft, event);
    setProblems("problems" in read ? read.problems : {});
    if ("create" in read) void create.run({ ...read.create, ...(from && { pollId: from.pollId }) }, (result) => open(result.event?.eventId));
    else if ("change" in read) {
      if (Object.keys(read.change).length === 0) open(event!.eventId);
      else void update.run({ ...read.change, expectedVersion: event!.version }, () => open(event!.eventId));
    }
  };

  const isFixed = hasStarted(event);
  const starts = startChoices(!!config.livekitOrigin, event);
  const error = create.error ?? update.error;
  const reason = (error as { reason?: string } | undefined)?.reason;
  const setWall = (which: "start" | "end", part: Partial<Wall>) => change({ [which]: { ...draft[which], ...part } });
  return (
    <>
      <Field label="Title" maxLength={200} value={draft.title} onChangeText={(title) => change({ title })} error={problems.title} />
      {isFixed ? <Text>{`Started: ${describeTime(event?.startTime, undefined, draft.zone)}`}</Text> : (
        <View style={{ gap: 12 }}>
          <WallField mode="date" label="Start day" empty="Not chosen" value={draft.start.day} onChange={(day) => setWall("start", { day })} />
          <WallField mode="time" label="Start time" empty="Not chosen" value={draft.start.time} onChange={(time) => setWall("start", { time })} />
          {problems.start && <Text tone="danger" accessibilityLiveRegion="polite">{problems.start}</Text>}
        </View>
      )}
      <View style={{ gap: 12 }}>
        <Text kind="extra">
          {`The end is optional. Once saved, it can be changed, but not removed.${isFixed ? " With an end in the past, the event is over and nothing can be changed any more." : ""}`}
        </Text>
        <WallField mode="date" label="End day" empty="No end" initial={draft.start.day} value={draft.end.day} onChange={(day) => setWall("end", { day })} />
        <WallField mode="time" label="End time" empty="No end" initial={draft.start.time} value={draft.end.time} onChange={(time) => setWall("end", { time })} />
        {!event?.endTime && (draft.end.day || draft.end.time) ? <Button kind="ordinary" label="Remove the end" onPress={() => change({ end: { day: "", time: "" } })} /> : null}
        {problems.end && <Text tone="danger" accessibilityLiveRegion="polite">{problems.end}</Text>}
      </View>
      <Select
        label="Time zone" hint="Where the event takes place. The times above are in this zone." error={problems.zone} value={draft.zone} onChange={(zone) => change({ zone })}
        options={ZONES.includes(draft.zone) ? zoneOptions : [zoneOption(draft.zone), ...zoneOptions]}
      />
      <Field
        label="Place (optional)" maxLength={200} value={draft.placeName} onChangeText={(placeName) => change({ placeName })}
        hint={event?.place?.latitude === undefined ? undefined : "This place has a meeting point on the map. Changing the place or its address removes it, unless you choose another one."}
      />
      <Field label="Address (optional)" maxLength={500} value={draft.placeAddress} onChangeText={(placeAddress) => change({ placeAddress })} />
      {!!config.mapOrigin && <MeetingPoint spot={draft.spot} onChange={(spot) => change({ spot })} />}
      <Field label="Description (optional)" maxLength={4000} multiline value={draft.description} onChangeText={(description) => change({ description })} />

      {isFixed ? <Text kind="extra">The event has started. Its start, start action and reminders can no longer be changed.</Text> : (
        <>
          {starts.length > 1 ? (
            <View accessibilityRole="radiogroup" accessibilityLabel="What happens at the start?">
              <Text kind="label">What happens at the start?</Text>
              {starts.map(([value, label]) => <Choice key={value} isOne label={label} isChosen={draft.action === value} onPress={() => change({ action: value })} />)}
            </View>
          ) : <Text kind="extra">Everybody in the group is notified at the start.</Text>}
          <View>
            <Text kind="label">Reminders</Text>
            <Text kind="extra">For everybody who answers yes or maybe, and for the person who planned it unless they answer no.</Text>
            {reminderChoices(event).map((minutes) => {
              const isOn = draft.reminders.includes(minutes);
              return (
                <Choice
                  key={minutes} label={describeReminder(minutes)} isChosen={isOn}
                  onPress={() => change({ reminders: isOn ? draft.reminders.filter((one) => one !== minutes) : [...draft.reminders, minutes] })}
                />
              );
            })}
            {problems.reminders && <Text tone="danger" accessibilityLiveRegion="polite">{problems.reminders}</Text>}
          </View>
        </>
      )}

      {Object.keys(problems).length > 0 && <Note tone="danger">Nothing was saved. Look at the fields marked above.</Note>}
      <ErrorNote
        error={error}
        messages={{
          ...(from && { FAILED_PRECONDITION: "There is already an event from this poll." }),
          STALE_VERSION: "Somebody changed this event in the meantime. Nothing was saved. Open the current version and enter your change again.",
          EVENT_NOT_OPEN: "This event was cancelled, has started or is over. Nothing was saved. Open the current version to see what can still be changed.",
        }}
      />
      {onStartAgain && (reason === "STALE_VERSION" || reason === "EVENT_NOT_OPEN") && (
        <Button kind="ordinary" label="Open the current version" busyLabel="Loading" isBusy={isStarting} onPress={onStartAgain} />
      )}
      <Button label={event ? "Save changes" : "Plan event"} busyLabel="Saving" isBusy={create.isPending || update.isPending || isSaved} onPress={submit} />
    </>
  );
}
