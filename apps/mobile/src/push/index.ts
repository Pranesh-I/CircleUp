import * as Crypto from "expo-crypto";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { api } from "@/auth";
import { nativeCalls } from "@/calls/native";
import { unwrap, withKey } from "@/lib/api/client";
import { Registration, type Ports, type Registered } from "./registration";

const GENERAL = "general";
const KEY = "circleup.push";

export const ports: Ports = {
  token: async () => String((await Notifications.getDevicePushTokenAsync()).data),
  forgetToken: () => Notifications.unregisterForNotificationsAsync(),
  register: async (pushToken) => (await unwrap(api.POST("/v1/me/devices", { params: { header: withKey(Crypto.randomUUID()) }, body: { platform: "DEVICE_PLATFORM_ANDROID", pushToken } }))).deviceId,
  unregister: async (deviceId) => void await unwrap(api.DELETE("/v1/me/devices/{deviceId}", { params: { path: { deviceId }, header: withKey(Crypto.randomUUID()) } })),
  recall: async () => JSON.parse(await SecureStore.getItemAsync(KEY) ?? "null") as Registered | null ?? undefined,
  remember: (registered) => registered ? SecureStore.setItemAsync(KEY, JSON.stringify(registered)) : SecureStore.deleteItemAsync(KEY),
};
export const registration = new Registration(ports);

/** Android asks for the permission only when a channel exists. */
export async function prepareChannels(): Promise<void> {
  nativeCalls?.prepare();
  await Notifications.setNotificationChannelAsync(GENERAL, { name: "Groups, events and expenses", importance: Notifications.AndroidImportance.DEFAULT });
}

/** While the app is in front. Calls do not come this way: modules/incoming-call takes them. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});
