"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import Link from "@/components/link";
import { toast } from "@/components/toasts";
import { ButtonLink, Notice } from "@/components/ui";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";

/** For the person who planned the event and the group's owner. */
export function EventControls({ groupId, event, canChange, hasCalls }: { groupId: string; event: Schemas["Event"]; hasCalls: boolean; canChange: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState<ReactNode>();
  const path = { groupId, eventId: event.eventId };
  const isScheduled = event.status === "EVENT_STATUS_SCHEDULED";
  const isVideo = event.callKind === "CALL_KIND_VIDEO";

  function finish(text?: ReactNode) {
    setMessage(text);
    router.refresh();
  }

  return (
    <>
      {message && <Notice>{message}</Notice>}
      {/* A new version of the event makes the buttons available again. */}
      <div key={event.version} className="flex flex-wrap gap-3">
        {canChange && (
          <>
            <ButtonLink href={`/groups/${groupId}/events/${event.eventId}/edit`} variant="secondary">Change event</ButtonLink>
            <ConfirmAction
              label="Notify everybody now" variant="secondary" title="Notify everybody now?" confirm="Notify" confirming="Notifying…"
              perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/events/{eventId}/call-or-notify", { params: { path, header: withKey(key) }, body: { action: "START_ACTION_NOTIFY" } }))}
              onDone={() => { toast("Everybody in the group is being notified."); finish(); }}
            >
              All members hear that the event has started.{isScheduled && " This replaces what was planned for the start, and no more reminders are sent."}
            </ConfirmAction>
            {hasCalls && <ConfirmAction
              label="Start a call now" variant="secondary" title={`Start ${isVideo ? "a video" : "an audio"} call now?`} confirm="Start call" confirming="Starting…"
              perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/events/{eventId}/call-or-notify", {
                params: { path, header: withKey(key) }, body: { action: "START_ACTION_CALL", callKind: isVideo ? "CALL_KIND_VIDEO" : "CALL_KIND_AUDIO" },
              }))}
              onDone={() => finish(<>The call was requested. It rings for the members in a moment. <Link className="font-medium underline" href={`/groups/${groupId}/calls`}>Go to calls</Link></>)}
              messages={{ FEATURE_DISABLED: "Calls are switched off for this group. You can notify everybody instead." }}
            >
              It rings for all members.{isScheduled && " This replaces what was planned for the start, and no more reminders are sent."}
            </ConfirmAction>}
          </>
        )}
        <ConfirmAction
          label="Cancel event" title={`Cancel “${event.title}”?`} confirm="Cancel event" confirming="Cancelling…" dismiss="Keep event" isHeld
          perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/events/{eventId}/cancel", { params: { path, header: withKey(key) } }))}
          onDone={() => finish()}
        >
          It stays in the list, marked as cancelled. The person who planned it and everybody who answered yes or maybe are told. This cannot be undone.
        </ConfirmAction>
      </div>
    </>
  );
}
