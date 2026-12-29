import { randomUUID } from "expo-crypto";
import { useEffect } from "react";
import { AppState } from "react-native";
import { api } from "@/auth";
import { withKey } from "@/lib/api/client";

/** The server counts somebody as online for a little more than two of these. */
const EVERY_MS = 60_000;

/** Tells the other members of one's groups that this person is here, while the app is in front. */
export function Presence() {
  useEffect(() => {
    const tell = () => {
      if (AppState.currentState !== "active") return;
      // Nobody waits for the answer, and the next one follows in a minute.
      void api.POST("/v1/me/presence", { params: { header: withKey(randomUUID()) } }).catch(() => undefined);
    };
    tell();
    const timer = setInterval(tell, EVERY_MS);
    const back = AppState.addEventListener("change", tell);
    return () => {
      clearInterval(timer);
      back.remove();
    };
  }, []);
  return null;
}
