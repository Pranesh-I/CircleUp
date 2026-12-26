import { useState, useSyncExternalStore } from "react";
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from "react-native";
import { changeSettings } from "@/settings";
import { isCalm } from "./motion";
import { dark, light } from "./theme";

interface Wipe { id: number; x: number; y: number; isDark: boolean }
let wipe: Wipe | undefined;
const listeners = new Set<() => void>();
const show = (next: Wipe | undefined) => { wipe = next; listeners.forEach((tell) => tell()); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

/** The other look grows as a circle out of the place that was pressed. */
export function changeLook(isDark: boolean, { x, y }: { x: number; y: number }): void {
  if (isCalm()) changeSettings({ isDark });
  else if (!wipe) show({ id: Date.now(), x, y, isDark });
}

/** Above everything. The look itself changes while the circle covers the screen. */
export function WipeCover() {
  const now = useSyncExternalStore(subscribe, () => wipe);
  return now ? <Cover key={now.id} {...now} /> : null;
}
function Cover({ x, y, isDark }: Wipe) {
  const { width, height } = useWindowDimensions();
  const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 20;
  const [grown] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  const [isStarted, setStarted] = useState(false);
  const start = () => {
    if (isStarted) return;
    setStarted(true);
    Animated.timing(grown, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => {
      changeSettings({ isDark });
      Animated.timing(opacity, { toValue: 0, duration: 220, delay: 60, useNativeDriver: true }).start(() => show(undefined));
    });
  };
  return (
    <View onLayout={start} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      <Animated.View style={{ position: "absolute", left: x - radius, top: y - radius, width: 2 * radius, height: 2 * radius, borderRadius: radius, backgroundColor: (isDark ? dark : light).page, opacity, transform: [{ scale: grown }] }} />
    </View>
  );
}
