import { usePathname, useRouter } from "expo-router";
import { useEffect, useEffectEvent, useRef } from "react";
import { AppState } from "react-native";
import { api } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { findIncoming, mayRing } from "./incoming";
import { type Answer, nativeCalls } from "./native";

const EVERY_MS = 2_500;

/** Opens the ringing screen from wherever the person is, while the app is in front. When it is not, modules/incoming-call rings, and hands over the call that the person answered. */
export function Ringer() {
  const router = useRouter();
  const pathname = usePathname();
  const shown = useRef(new Set<string>());
  const isLooking = useRef(false);

  // Looks at the path again: the person may have opened a call in the meantime.
  const open = useEffectEvent((call: ReturnType<typeof findIncoming>) => {
    if (!call || !mayRing(pathname)) return;
    shown.current.add(call.callId);
    nativeCalls?.stop(call.callId);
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

  const take = useEffectEvent((answer: Answer | null | undefined) => {
    if (!answer) return;
    const { action, groupId, callId } = answer;
    if (action === "open") return open({ groupId, callId });
    shown.current.add(callId);
    if (!pathname.endsWith(`/calls/${callId}`)) router.push({ pathname: "/groups/[groupId]/calls/[callId]", params: { groupId, callId, join: "now", microphone: "on", camera: "off" } });
  });
  useEffect(() => {
    take(nativeCalls?.takeAnswer());
    const later = nativeCalls?.addListener("onAnswer", (answer) => take(answer));
    return () => later?.remove();
  }, []);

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
