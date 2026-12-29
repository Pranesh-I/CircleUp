import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { api } from "@/auth";
import { markSeen } from "@/groups/unread";
import { unwrap, withKey } from "@/lib/api/client";

/** Tells the server up to where this person has read: the newest message, while the end of the conversation is on the screen. */
export function useSeen(groupId: string, newest: number, isAtEnd: boolean): void {
  const told = useRef(0);
  const isFocused = useRef(false);
  const tell = useRef<() => void>(undefined);
  useEffect(() => {
    tell.current = () => {
      if (!isFocused.current || !isAtEnd || newest <= told.current || AppState.currentState !== "active") return;
      const before = told.current;
      told.current = newest;
      // Nobody waits for it. After a failure, the next message or the next look at the page tries again.
      unwrap(api.POST("/v1/groups/{groupId}/messages/read", { params: { path: { groupId }, header: withKey(randomUUID()) }, body: { sequence: String(newest) } }))
        .then(() => markSeen(groupId), () => { if (told.current === newest) told.current = before; });
    };
    tell.current();
  }, [groupId, newest, isAtEnd]);
  useFocusEffect(useCallback(() => {
    isFocused.current = true;
    tell.current?.();
    const back = AppState.addEventListener("change", () => tell.current?.());
    return () => {
      isFocused.current = false;
      back.remove();
    };
  }, []));
}
