import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { config } from "@/config";
import { ConfirmAction } from "@/expenses/parts";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { Button, Note } from "@/ui/parts";

/** For the person who planned the event and the group's owner. */
export function EventControls({ groupId, event, canChange, reload }: { groupId: string; event: Schemas["Event"]; canChange: boolean; reload: () => Promise<void> }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [isCalling, setCalling] = useState(false);
  const path = { groupId, eventId: event.eventId };
  const isVideo = event.callKind === "CALL_KIND_VIDEO";
  const replaces = event.status === "EVENT_STATUS_SCHEDULED" ? " This replaces what was planned for the start, and no more reminders are sent." : "";
  const refresh = () => void reload();
  const finish = (text: string, isCall = false) => {
    setMessage(text);
    setCalling(isCall);
    refresh();
  };
  return (
    <>
      {message ? <Note>{message}</Note> : null}
      {isCalling && <Button label="Go to calls" onPress={() => router.push({ pathname: "/groups/[groupId]/calls", params: { groupId } })} />}
      {/* A new version of the event makes the buttons available again. */}
      <View key={event.version} style={{ gap: 16 }}>
        {canChange && (
          <>
            <Button kind="ordinary" label="Change event" onPress={() => router.push({ pathname: "/groups/[groupId]/events/[eventId]/edit", params: path })} />
            <ConfirmAction
              kind="ordinary" label="Notify everybody now" title="Notify everybody now?" confirm="Notify" confirming="Notifying" onRefused={refresh}
              perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/events/{eventId}/call-or-notify", { params: { path, header: withKey(key) }, body: { action: "START_ACTION_NOTIFY" } }))}
              onDone={() => finish("Everybody in the group is being notified.")}
            >
              {`All members hear that the event has started.${replaces}`}
            </ConfirmAction>
            {config.livekitOrigin ? (
              <ConfirmAction
                kind="ordinary" label="Start a call now" title={`Start ${isVideo ? "a video" : "an audio"} call now?`} confirm="Start call" confirming="Starting" onRefused={refresh}
                perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/events/{eventId}/call-or-notify", {
                  params: { path, header: withKey(key) }, body: { action: "START_ACTION_CALL", callKind: isVideo ? "CALL_KIND_VIDEO" : "CALL_KIND_AUDIO" },
                }))}
                onDone={() => finish("The call was requested. It rings for the members in a moment.", true)}
                messages={{ FEATURE_DISABLED: "Calls are switched off for this group. You can notify everybody instead." }}
              >
                {`It rings for all members.${replaces}`}
              </ConfirmAction>
            ) : null}
          </>
        )}
        <ConfirmAction
          label="Cancel event" title={`Cancel “${event.title}”?`} confirm="Cancel event" confirming="Cancelling" dismiss="Keep event" onDone={() => finish("")} onRefused={refresh}
          perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/events/{eventId}/cancel", { params: { path, header: withKey(key) } }))}
        >
          It stays in the list, marked as cancelled. The person who planned it and everybody who answered yes or maybe are told. This cannot be undone.
        </ConfirmAction>
      </View>
    </>
  );
}
