import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, View } from "react-native";
import { nativeCalls } from "@/calls/native";
import { Button, Note, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { prepareChannels, registration } from ".";
import { pageOf } from "./tap";

/** Keeps this phone registered while somebody is signed in and allows notifications. */
export function PushRegistration() {
  useEffect(() => {
    // Without a network it is tried again when the app comes back to the front.
    const register = async (renewed?: string) => {
      await prepareChannels();
      if ((await Notifications.getPermissionsAsync()).granted) await registration.start(renewed);
    };
    const attempt = (renewed?: string) => void register(renewed).catch((error: unknown) => { if (__DEV__) console.warn("This phone is not registered for push messages:", String(error)); });
    attempt();
    const back = AppState.addEventListener("change", (state) => { if (state === "active") attempt(); });
    const renewed = Notifications.addPushTokenListener(({ data }) => attempt(String(data)));
    return () => {
      back.remove();
      renewed.remove();
    };
  }, []);
  return null;
}

/** A pressed notification about new messages or a debt opens that page, also when it started the app. */
export function PushTaps() {
  const router = useRouter();
  const pressed = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const found = pageOf(pressed?.notification.request.content.data);
    if (!found) return;
    Notifications.clearLastNotificationResponse(); // Once only, not again at the next start.
    router.navigate({ pathname: `/groups/[groupId]/${found.page}`, params: { groupId: found.groupId } });
  }, [pressed, router]);
  return null;
}

/** Says why before the phone asks. Hidden once it is allowed. */
export function PushPrompt() {
  const [permission, setPermission] = useState<{ granted: boolean; canAskAgain: boolean }>();
  const look = useCallback(() => void Notifications.getPermissionsAsync().then(setPermission, () => undefined), []);
  useEffect(() => {
    look();
    const back = AppState.addEventListener("change", look);
    return () => back.remove();
  }, [look]);
  const allow = useAction(async () => {
    await prepareChannels();
    if (permission?.canAskAgain === false) return Linking.openSettings();
    const answer = await Notifications.requestPermissionsAsync();
    setPermission(answer);
    if (answer.granted) await registration.start();
  });
  if (!permission) return null;
  if (permission.granted && !allow.error) {
    if (nativeCalls?.mayFillScreen() !== false) return null;
    return (
      <View style={{ gap: 12 }}>
        <Text kind="heading">Show calls on the lock screen</Text>
        <Text>Your phone needs one more permission to wake up for a call: full screen notifications.</Text>
        <Button kind="ordinary" label="Open this setting" onPress={() => nativeCalls?.openScreenSettings()} />
      </View>
    );
  }
  return (
    <View style={{ gap: 12 }}>
      <Text kind="heading">Hear calls when CircleUp is closed</Text>
      <Text>Your phone then rings for calls and shows news from your groups. The messages name no group and no person.</Text>
      {!!allow.error && <Note tone="danger">This phone could not be set up for notifications. Try again.</Note>}
      <Button kind="ordinary" label={permission.canAskAgain ? "Turn on notifications" : "Open phone settings"} busyLabel="Turning on" isBusy={allow.isPending} onPress={() => void allow.run(undefined)} />
    </View>
  );
}
