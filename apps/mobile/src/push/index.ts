import * as Crypto from "expo-crypto";
import * as Notifications from "expo-notifications";
import { api } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import { Registration, type Ports } from "./registration";

/** A channel's sound cannot be changed later: a new sound needs a new ID, also in Notification's fcm.py. */
const CALLS = "calls";
const GENERAL = "general";

export const ports: Ports = {
  token: async () => String((await Notifications.getDevicePushTokenAsync()).data),
  forgetToken: () => Notifications.unregisterForNotificationsAsync(),
  register: async (pushToken) => (await unwrap(api.POST("/v1/me/devices", { params: { header: withKey(Crypto.randomUUID()) }, body: { platform: "DEVICE_PLATFORM_ANDROID", pushToken } }))).deviceId,
  unregister: async (deviceId) => void await unwrap(api.DELETE("/v1/me/devices/{deviceId}", { params: { path: { deviceId }, header: withKey(Crypto.randomUUID()) } })),
};
export const registration = new Registration(ports);

/** Android asks for the permission only when a channel exists. */
export async function prepareChannels(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CALLS, {
    name: "Incoming calls", importance: Notifications.AndroidImportance.MAX, sound: "ring.wav",
    audioAttributes: { usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE, contentType: Notifications.AndroidAudioContentType.SONIFICATION },
    vibrationPattern: Array.from({ length: 24 }, (_, i) => (i % 2 ? 900 : 1_100)), enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync(GENERAL, { name: "Groups, events and expenses", importance: Notifications.AndroidImportance.DEFAULT });
}

const LIVE = ["INCOMING_CALL", "CALL_ENDED"];
/** While the app is in front it rings by itself, with its own screen. */
Notifications.setNotificationHandler({
  handleNotification: async ({ request }) => {
    const isShown = !LIVE.includes(String(request.content.data?.kind));
    return { shouldShowBanner: isShown, shouldShowList: isShown, shouldPlaySound: false, shouldSetBadge: false };
  },
});

/** Stops the ringing of a call's notification. Its identifier contains the call's ID, which the server gave as its tag. */
export async function silence(callId: string): Promise<void> {
  const shown = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(shown.filter(({ request }) => request.identifier.includes(callId) || request.content.data?.call_id === callId)
    .map(({ request }) => Notifications.dismissNotificationAsync(request.identifier)));
}
