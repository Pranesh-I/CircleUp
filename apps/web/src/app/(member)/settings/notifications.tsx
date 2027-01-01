"use client";

import { useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import type { IconName } from "@/components/icon";
import { Switch } from "@/components/switch";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";

type Kind = Schemas["NotificationKind"];

/** The kinds that the services send to phones today. The contract knows more, but a switch for those would do nothing. The phone app has the same. */
const KINDS: [Kind, string, IconName][] = [
  ["NOTIFICATION_KIND_INCOMING_CALL", "Incoming calls", "call"], ["NOTIFICATION_KIND_GROUP_INVITATION", "Invitations to a group", "people"],
  ["NOTIFICATION_KIND_EVENT_CHANGED", "Changed or cancelled events", "event"], ["NOTIFICATION_KIND_EVENT_REMINDER", "Reminders before an event", "event"],
  ["NOTIFICATION_KIND_EVENT_STARTED", "An event starts", "event"],
  ["NOTIFICATION_KIND_CHAT_MESSAGE", "New messages", "chat"], ["NOTIFICATION_KIND_SETTLEMENT_CHANGED", "Payment reminders", "money"],
];

/** Counts at once, for this account on every phone. */
export function Notifications({ preferences: loaded }: { preferences: Schemas["Preferences"] }) {
  /** What was saved last, until the page is read again. */
  const [last, setLast] = useState<{ after: Schemas["Preferences"]; preferences: Schemas["Preferences"] }>();
  const preferences = last?.after === loaded ? last.preferences : loaded;
  const { run, pending, error } = useAction((api, wanted: Schemas["Preferences"], key) => unwrap(
    api.PUT("/v1/me/notification-preferences", { params: { header: withKey(key) }, body: { preferences: wanted } }),
  ));
  // Saving replaces everything, so what this page does not show goes back as it was.
  const save = (part: Schemas["Preferences"]) => {
    const wanted = { ...preferences, ...part };
    void run(wanted, ({ preferences: saved }) => setLast({ after: loaded, preferences: saved ?? wanted }));
  };
  const hasAny = preferences.pushEnabled === true;
  const muted = preferences.mutedKinds ?? [];
  return (
    <>
      <p className="mb-3 text-muted">Choose what your phones tell you. It counts for every phone where you are signed in.</p>
      <ErrorNotice error={error} />
      <Switch icon="bell" label="Notifications on your phones" checked={hasAny} disabled={pending} onChange={(on) => save({ pushEnabled: on })} />
      {KINDS.map(([kind, label, icon]) => (
        <Switch
          key={kind} icon={icon} label={label} checked={hasAny && !muted.includes(kind)} disabled={pending || !hasAny}
          onChange={(on) => save({ mutedKinds: on ? muted.filter((one) => one !== kind) : [...muted, kind] })}
        />
      ))}
      <Switch icon="chat" label="Show names and messages" checked={hasAny && !preferences.hidePreviews} disabled={pending || !hasAny} onChange={(on) => save({ hidePreviews: !on })} />
      <p className="mt-3 text-sm text-muted">Without “Incoming calls” your phone rings only while CircleUp is open. Invitations, events and messages still appear in CircleUp. With “Show names and messages”, a new message shows the group, who wrote it and the words, a call shows the group and who is calling, and a payment reminder shows who asks and how much, also on the locked screen. They then pass through Google’s notification service. Without it, your phone only says that there is a new message, a call or a reminder. One group alone can be muted on its page “Members”.</p>
    </>
  );
}
