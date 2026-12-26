import { type ReactNode, useEffect } from "react";
import { AppState, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, ErrorNote, Note, Text } from "@/ui/parts";
import { EDGE, useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import { currentPosition, loadSharing, sharing, useSharing } from ".";
import { formatClock } from "./places";
import type { Shared } from "./sharing";

const PROBLEMS = {
  device: "This phone does not say where it is. Check that its location is switched on, and that CircleUp may use it.",
  refused: "Your position was refused. Check that the date and time of this phone are right.",
};
const LOOK_EVERY_MS = 60_000;

/** One's own sharing, below every page: that it goes on must always be visible, with a way to stop it. */
export function SharingFrame({ isIn, children }: { isIn: boolean; children: ReactNode }) {
  const state = useSharing();
  const insets = useSafeAreaInsets();
  const colours = useColours();
  useEffect(() => {
    if (!isIn) return sharing.clear();
    const look = () => {
      if (AppState.currentState !== "active") return;
      sharing.sweep();
      void loadSharing().catch(() => undefined); // Not registered yet, or Location does not answer.
    };
    look();
    const back = AppState.addEventListener("change", look);
    const timer = setInterval(look, LOOK_EVERY_MS);
    return () => {
      back.remove();
      clearInterval(timer);
    };
  }, [isIn]);
  const next = Math.min(...state.sharing.map((one) => Date.parse(one.expireTime)));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => sharing.sweep(), Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [next]);

  const isShown = isIn && state.sharing.length > 0;
  return (
    <View style={{ flex: 1 }}>
      {/* The pages end where the bar begins, so they need no room for the phone's own buttons. */}
      <SafeAreaInsetsContext.Provider value={isShown ? { ...insets, bottom: 0 } : insets}><View style={{ flex: 1 }}>{children}</View></SafeAreaInsetsContext.Provider>
      {isShown && (
        <View accessibilityLabel="Your location" style={{ backgroundColor: colours.surface, borderTopWidth: 1, borderColor: colours.line, paddingHorizontal: EDGE, paddingTop: 10, paddingBottom: insets.bottom + 10, gap: 10 }}>
          {state.sharing.map((one) => <Bar key={one.sessionId} one={one} isSending={state.sending.has(one.sessionId)} />)}
          {state.problem && <Note tone="warn">{PROBLEMS[state.problem]}</Note>}
        </View>
      )}
    </View>
  );
}

function Bar({ one, isSending }: { one: Shared; isSending: boolean }) {
  const stop = useAction(() => sharing.stop(one.sessionId));
  const send = useAction(async () => sharing.begin(one, await currentPosition()));
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text kind="label">Sharing with {one.groupName}</Text>
          <Text kind="extra">Until {formatClock(one.expireTime)}.{isSending ? "" : " This phone does not send. The last position stays visible."}</Text>
        </View>
        <Button kind="danger" label="Stop" busyLabel="Stopping" isBusy={stop.isPending} onPress={() => void stop.run(undefined)} />
      </View>
      {!isSending && <Button kind="ordinary" label="Send from this phone" busyLabel="Finding your location" isBusy={send.isPending} onPress={() => void send.run(undefined)} />}
      <ErrorNote error={stop.error ?? send.error} />
    </View>
  );
}
