import { useEffect, useState, useSyncExternalStore } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "./icons";
import { CheckMark, EASE, isCalm, useFollow } from "./motion";
import { Text } from "./parts";
import { EDGE, usePlainColours } from "./theme";

interface Toast { id: number; text: string }
const SHOWN_MS = 5_000;
const MOST = 3;
let toasts: Toast[] = [];
let last = 0;
const listeners = new Set<() => void>();
const change = (next: Toast[]) => { toasts = next; listeners.forEach((tell) => tell()); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const remove = (id: number) => change(toasts.filter((one) => one.id !== id));

/** Says shortly that something worked. Never the only place for a failure, or for something that has to be done next. */
export function toast(text: string): void {
  last += 1;
  change([...toasts.filter((one) => one.text !== text), { id: last, text }].slice(-MOST));
}

/** The newest one lies on top. */
export function Toasts({ above }: { above: number }) {
  const shown = useSyncExternalStore(subscribe, () => toasts);
  const { bottom } = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" accessibilityLiveRegion="polite" style={[styles.place, { bottom: bottom + above }]}>
      {shown.map((one, i) => <Item key={one.id} toast={one} depth={shown.length - 1 - i} />)}
    </View>
  );
}

function Item({ toast: { id, text }, depth }: { toast: Toast; depth: number }) {
  const colours = usePlainColours();
  const [arrival] = useState(() => new Animated.Value(isCalm() ? 1 : 0));
  const back = useFollow(depth > 0);
  useEffect(() => {
    Animated.timing(arrival, { toValue: 1, duration: isCalm() ? 0 : 380, easing: EASE, useNativeDriver: true }).start();
    const timer = setTimeout(() => remove(id), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [arrival, id]);
  return (
    <Animated.View
      style={[styles.toast, {
        backgroundColor: colours.surface, borderColor: colours.line, zIndex: 10 - depth, opacity: arrival,
        transform: [
          { translateY: Animated.add(arrival.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }), back.interpolate({ inputRange: [0, 1], outputRange: [0, -11 * Math.max(1, depth)] })) },
          { scale: back.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - 0.05 * Math.max(1, depth)] }) },
        ],
      }]}
    >
      <CheckMark />
      <Text kind="label" style={{ flex: 1 }}>{text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={() => remove(id)} style={styles.close}><Icon name="close" size={18} color={colours.ink} /></Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: EDGE, right: EDGE, height: 64, justifyContent: "flex-end" },
  toast: { position: "absolute", left: 0, right: 0, bottom: 0, minHeight: 60, borderRadius: 16, borderWidth: 1, paddingLeft: 14, paddingRight: 6, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12, elevation: 6, shadowColor: "#14102a", shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 8 } },
  close: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
