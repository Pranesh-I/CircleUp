import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, PanResponder, StyleSheet, View } from "react-native";
import { Icon, type IconName } from "./icons";
import { EASE, isCalm } from "./motion";
import { useColours } from "./theme";

const NEEDED = 76;

/** Pulled to the left, it does what one of the actions in its menu does as well. So nobody has to know about it. */
export function SwipeRow({ icon, onSwipe, children }: { icon: IconName; onSwipe: () => void; children: ReactNode }) {
  const colours = useColours();
  const [by] = useState(() => new Animated.Value(0));
  const act = useRef(onSwipe);
  useEffect(() => { act.current = onSwipe; });
  // eslint-disable-next-line react-hooks/refs -- Read only while a finger moves.
  const [pan] = useState(() => {
    const back = () => Animated.timing(by, { toValue: 0, duration: isCalm() ? 0 : 260, easing: EASE, useNativeDriver: true }).start();
    return PanResponder.create({
      // Only a clear movement to the left, so that the page can still be scrolled.
      onMoveShouldSetPanResponder: (_, { dx, dy }) => dx < -12 && Math.abs(dx) > 2 * Math.abs(dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, { dx }) => by.setValue(dx > -NEEDED ? Math.min(0, dx) : -NEEDED + (dx + NEEDED) / 4),
      onPanResponderRelease: (_, { dx }) => { back(); if (dx <= -NEEDED) act.current(); },
      onPanResponderTerminate: back,
    });
  });
  const shown = by.interpolate({ inputRange: [-NEEDED, -20, 0], outputRange: [1, 0.2, 0], extrapolate: "clamp" });
  return (
    <View {...pan.panHandlers}>
      <Animated.View pointerEvents="none" style={[styles.action, { opacity: shown, transform: [{ scale: shown }] }]}><View style={[styles.round, { backgroundColor: colours.dangerTint }]}><Icon name={icon} size={20} color={colours.danger} /></View></Animated.View>
      <Animated.View style={{ transform: [{ translateX: by }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  action: { position: "absolute", right: 8, top: 0, bottom: 0, justifyContent: "center" },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
