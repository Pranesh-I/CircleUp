import * as Notifications from "expo-notifications";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useEffectEvent, useRef } from "react";
import { AppState } from "react-native";
import { api } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { silence } from "@/push";
import { findIncoming, fromPush, mayRing } from "./incoming";

const EVERY_MS = 2_500;

/** Opens the ringing screen from wherever the person is, while the app is in front. When it is not, a push message rings, and a tap on it opens the same screen. */
export function Ringer() {
  const router = useRouter();
  const pathname = usePathname();
  const shown = useRef(new Set<string>());
  const isLooking = useRef(false);

  // Looks at the path again: the person may have opened a call in the meantime.
  const open = useEffectEvent((call: ReturnType<typeof findIncoming>) => {
    if (!call || !mayRing(pathname)) return;
    shown.current.add(call.callId);
    void silence(call.callId).catch(() => undefined);
    router.push({ pathname: "/incoming/[groupId]/[callId]", params: { ...call } });
  });
  const look = useEffectEvent(async () => {
    if (isLooking.current || AppState.currentState !== "active" || !mayRing(pathname)) return;
    isLooking.current = true;
    try {
      const { notifications } = await unwrap(api.GET("/v1/me/notifications", { params: { query: { unreadOnly: true, pageSize: 20 } } }));
      open(findIncoming(notifications, shown.current));
    } catch {
      // The next look follows soon. What the person is doing now is not disturbed.
    } finally {
      isLooking.current = false;
    }
  });

  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!tapped) return;
    open(fromPush(tapped.notification.request.content.data));
    Notifications.clearLastNotificationResponse(); // Otherwise the next start of the app would open it again.
  }, [tapped]);

  useEffect(() => {
    void look();
    const timer = setInterval(() => void look(), EVERY_MS);
    const back = AppState.addEventListener("change", () => void look());
    return () => {
      clearInterval(timer);
      back.remove();
    };
  }, []);
  return null;
}
