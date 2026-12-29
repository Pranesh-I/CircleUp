import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { AppState } from "react-native";
import { api } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { LiveFeed, type LiveState } from "./live-feed";

const NOTHING: LiveState = { status: "connecting", people: [] };

/** Live positions while this page is in front. Behind another page or app there are neither questions nor positions. */
export function useLive(groupId: string, isOn: boolean): LiveState {
  const [state, setState] = useState(NOTHING);
  useFocusEffect(useCallback(() => {
    if (!isOn) return;
    const feed = new LiveFeed(async () => (await unwrap(api.GET("/v1/groups/{groupId}/location/live", { params: { path: { groupId } } }))).locations, setState);
    const look = () => { if (AppState.currentState === "active") feed.start(); else feed.stop(); };
    look();
    const change = AppState.addEventListener("change", look);
    return () => {
      change.remove();
      feed.stop();
    };
  }, [groupId, isOn]));
  return isOn ? state : NOTHING;
}
