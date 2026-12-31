"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useIsReady } from "@/components/button";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Card, Field, SelectField, TextAreaField } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { useTimeZone } from "@/components/use-time-zone";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { type Exact, spotOf } from "@/lib/circle-day";
import { currentName, describeReminder, formatEventTime, knownZone, MAXIMUM_AHEAD, MAXIMUM_REMINDERS, toInstant, toWallTime } from "@/lib/event-time";
import { MeetingPoint } from "./meeting-point";

const REMINDERS = [10, 60, 1440, 10_080];
const STARTS = [["NOTIFY", "Notify everybody"], ["AUDIO", "Start an audio call"], ["VIDEO", "Start a video call"]] as const;
type Start = (typeof STARTS)[number][0];
type Times = "start" | "end";

function startOf(event: Schemas["Event"] | undefined): Start {
  if (event?.startAction !== "START_ACTION_CALL") return "NOTIFY";
  return event.callKind === "CALL_KIND_VIDEO" ? "VIDEO" : "AUDIO";
}

function actionOf(start: Start): Pick<Schemas["CreateEventBody"], "startAction" | "callKind"> {
  return start === "NOTIFY" ? { startAction: "START_ACTION_NOTIFY" } : { startAction: "START_ACTION_CALL", callKind: `CALL_KIND_${start}` };
}

/** Plan an event, or change this one. A change sends only what is different, because Event keeps what is left out. */
export function EventForm({ groupId, zones, event, hasCalls, hasMap, from }: { groupId: string; zones: string[]; hasCalls: boolean; hasMap: boolean; event?: Schemas["Event"]; /** The poll that this new event comes from. */ from?: { pollId: string; title: string; description: string } }) {
  const router = useRouter();
  const isReady = useIsReady();
  const deviceZone = useTimeZone();
  const [chosenZone, setZone] = useState(event && knownZone(event.timeZone) === event.timeZone ? currentName(event.timeZone) : undefined);
  const zone = chosenZone ?? deviceZone ?? "UTC";
  const initial = {
    start: event?.startTime ? toWallTime(event.startTime, knownZone(event.timeZone)) : "",
    end: event?.endTime ? toWallTime(event.endTime, knownZone(event.timeZone)) : "",
  };
  const [reminders, setReminders] = useState(() => new Set(event ? event.reminderMinutesBefore : [60]));
  const [errors, setErrors] = useState<Partial<Record<"title" | Times | "reminders", string>>>({});
  const [saved, setSaved] = useState(false);
  /** Undefined until somebody chooses here. Then `at` is the new meeting point, or none. */
  const [meeting, setMeeting] = useState<{ at?: Exact }>();
  // Where calls are not set up, one that another app has planned stays, until somebody chooses differently.
  const starts = STARTS.filter(([value]) => hasCalls || value === "NOTIFY" || value === startOf(event));
  // Once it has started, its start, start action and reminders are fixed. The end and the time zone are not.
  const hasStarted = event?.status === "EVENT_STATUS_STARTED";

  const create = useAction((api, body: Schemas["CreateEventBody"], key) => unwrap(
    api.POST("/v1/groups/{groupId}/events", { params: { path: { groupId }, header: withKey(key) }, body }),
  ));
  const update = useAction((api, body: Schemas["UpdateEventBody"], key) => unwrap(
    api.PATCH("/v1/groups/{groupId}/events/{eventId}", { params: { path: { groupId, eventId: event!.eventId }, header: withKey(key) }, body }),
  ));
  const pending = create.pending || update.pending || saved;

  function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    const form = submission.currentTarget;
    const control = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const value = (name: string) => control(name).value.trim();
    const title = value("title");
    const description = value("description");
    const place = { name: value("placeName"), address: value("placeAddress"), ...meeting?.at };
    const found: typeof errors = { title: title ? undefined : "Enter a title." };
    const times: Partial<Record<Times, string>> = {};

    const isMoved = !event || zone !== currentName(event.timeZone);
    if (hasStarted) times.start = event.startTime;
    for (const name of hasStarted ? (["end"] as const) : (["start", "end"] as const)) {
      const wall = control(name).value;
      // An unchanged time keeps its exact moment.
      const kept = !isMoved && wall === initial[name] ? (name === "start" ? event.startTime : event.endTime) : undefined;
      times[name] = kept ?? toInstant(wall, zone);
      if (wall && !times[name]) found[name] = "The clocks skip this time on that day. Choose another.";
      else if (!wall && control(name).validity.badInput) found[name] = "Enter the date and the time.";
    }
    const start = Date.parse(times.start ?? "");
    if (!hasStarted) {
      if (!times.start) found.start ??= "Enter the date and the time.";
      else if (times.start !== event?.startTime && start <= Date.now()) found.start = "Choose a time in the future.";
      else if (start > Date.now() + MAXIMUM_AHEAD) found.start = "Choose a time in the next five years.";
      if (reminders.size > MAXIMUM_REMINDERS) found.reminders = `Choose at most ${MAXIMUM_REMINDERS}.`;
    }
    if (!times.end && initial.end) found.end ??= "The end can be changed, but not removed.";
    else if (times.start && times.end && Date.parse(times.end) <= start) found.end = "The end must be after the start.";
    setErrors(found);
    const first = (["title", "start", "end"] as const).find((name) => found[name]);
    if (first) control(first).focus();
    else if (found.reminders) document.getElementById("reminders")?.focus();
    if (first || found.reminders) return;

    const chosen = (new FormData(form).get("action") ?? startOf(event)) as Start;
    const minutes = [...reminders].sort((a, b) => b - a);
    const done = (eventId: string | undefined) => {
      setSaved(true); // Stays disabled while the next page loads.
      router.push(`/groups/${groupId}/events${eventId ? `/${eventId}` : ""}`);
    };
    if (!event) {
      void create.run({
        title, description, startTime: times.start, timeZone: zone, reminderMinutesBefore: minutes, ...actionOf(chosen),
        ...(times.end && { endTime: times.end }), ...((place.name || place.address || meeting?.at) && { place }), ...(from && { pollId: from.pollId }),
      }, (result) => done(result.event?.eventId));
      return;
    }
    const changes: Schemas["UpdateEventBody"] = {
      ...(title !== event.title && { title }),
      ...(description !== event.description.trim() && { description }),
      // A meeting point that nobody chose anew belongs to the old place.
      ...((meeting || place.name !== (event.place?.name ?? "").trim() || place.address !== (event.place?.address ?? "").trim()) && { place }),
      ...(times.end !== event.endTime && { endTime: times.end }),
      ...(isMoved && { timeZone: zone }),
      ...(!hasStarted && {
        ...(times.start !== event.startTime && { startTime: times.start }),
        ...(chosen !== startOf(event) && actionOf(chosen)),
        ...(minutes.join() !== [...event.reminderMinutesBefore].sort((a, b) => b - a).join() && { reminders: { minutesBefore: minutes } }),
      }),
    };
    if (Object.keys(changes).length === 0) done(event.eventId);
    else void update.run({ ...changes, expectedVersion: event.version }, () => done(event.eventId));
  }

  return (
    // Nothing can be entered, or brought back by the browser, before this code runs. The page would show it, but another time zone
    // or other reminders would be saved.
    <form onSubmit={submit} noValidate autoComplete="off" className="form-cards">
      <fieldset disabled={!isReady} className="contents">
      <div className="form-notice"><ErrorNotice error={create.error ?? update.error} messages={from && { FAILED_PRECONDITION: "There is already an event from this poll." }} /></div>
      <Card title="The event">
      <Field name="title" label="Title" maxLength={200} autoComplete="off" defaultValue={event?.title ?? from?.title} error={errors.title} />
      {hasStarted
        ? <p className="mb-4">Started: {formatEventTime(event.startTime, undefined, zone)}</p>
        : <Field name="start" type="datetime-local" label="Start" defaultValue={initial.start} error={errors.start} />}
      <Field
        name="end" type="datetime-local" label="End (optional)" defaultValue={initial.end} error={errors.end}
        hint={hasStarted ? "Once saved, the end can be changed, but not removed. With an end in the past, the event is over and nothing can be changed any more."
          : "Once saved, the end can be changed, but not removed."}
      />
      <SelectField name="timeZone" label="Time zone" hint="Where the event takes place. The times above are in this zone." value={zone} onChange={(change) => setZone(change.target.value)}>
        {(zones.includes(zone) ? zones : [zone, ...zones]).map((name) => <option key={name} value={name}>{name.replaceAll("_", " ")}</option>)}
      </SelectField>
      <Field
        name="placeName" label="Place (optional)" maxLength={200} autoComplete="off" defaultValue={event?.place?.name}
        hint={event?.place?.latitude === undefined || meeting ? undefined : "This place has a meeting point on the map. Changing the place or its address removes it, unless you choose one again."}
      />
      <Field name="placeAddress" label="Address (optional)" maxLength={500} autoComplete="off" defaultValue={event?.place?.address} />
      {hasMap && <MeetingPoint spot={meeting ? meeting.at : spotOf(event?.place)} onChange={(at) => setMeeting({ at })} />}
      <TextAreaField name="description" label="Description (optional)" maxLength={4000} rows={5} defaultValue={event?.description ?? from?.description} />
      </Card>
      <Card title="Start and reminders">
      {hasStarted ? <p className="mb-4 text-muted">The event has started. Its start, start action and reminders can no longer be changed.</p> : (
        <>
          {starts.length > 1 ? (
            <fieldset className="mb-4">
              <legend className="mb-1 font-medium">What happens at the start?</legend>
              <div className="choices is-stacked">
                {starts.map(([value, label]) => (
                  <label key={value} className="choice"><input type="radio" name="action" value={value} defaultChecked={value === startOf(event)} />{label}</label>
                ))}
              </div>
            </fieldset>
          ) : <p className="mb-4 text-muted">Everybody in the group is notified at the start.</p>}
          <fieldset id="reminders" tabIndex={-1} className="mb-4" aria-describedby={errors.reminders ? "reminders-hint reminders-error" : "reminders-hint"}>
            <legend className="mb-1 font-medium">Reminders</legend>
            <p id="reminders-hint" className="mb-1 text-sm text-muted">For everybody who answers yes or maybe, and for the person who planned it unless they answer no.</p>
            {[...new Set([...REMINDERS, ...(event?.reminderMinutesBefore ?? [])])].sort((a, b) => a - b).map((minutes) => (
              <label key={minutes} className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox" checked={reminders.has(minutes)} className="size-5 shrink-0 accent-accent"
                  onChange={(change) => {
                    const next = new Set(reminders);
                    if (change.target.checked) next.add(minutes);
                    else next.delete(minutes);
                    setReminders(next);
                  }}
                />
                {describeReminder(minutes)}
              </label>
            ))}
            {errors.reminders && <p id="reminders-error" role="alert" className="mt-1 text-sm text-danger">{errors.reminders}</p>}
          </fieldset>
        </>
      )}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : event ? "Save changes" : "Plan event"}</Button>
      </Card>
      </fieldset>
    </form>
  );
}
