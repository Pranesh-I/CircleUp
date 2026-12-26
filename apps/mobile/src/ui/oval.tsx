import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text as NativeText, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { neutral } from "./colours";
import { GROUP, HOME, type Point, pointsOnOval } from "./oval-points";
import { font } from "./theme";

const LINE = 4;
const drawings = { home: HOME, group: GROUP };

/** The size of the half oval on this phone, and the middles of `count` buttons on its line. Drawn for 390 points, and narrower where there is less. */
export function useOval(kind: keyof typeof drawings, count: number) {
  const screen = useWindowDimensions().width;
  const insets = useSafeAreaInsets();
  const drawn = drawings[kind];
  const width = Math.min(drawn.width, screen - 2 * 28);
  const above = Math.max(0, insets.top - 34); // The drawing leaves 34 points for the clock.
  return { width, height: drawn.height + above, above, points: pointsOnOval(drawn, width, count).map((point) => ({ ...point, y: point.y + above })) };
}

/** Flat at the top edge of the screen, and a true half ellipse at the bottom. What is on it is placed by `at`. */
export function Oval({ width, height, above, fill, line, children }: { width: number; height: number; above: number; fill: string; line: string; children: ReactNode }) {
  const [a, b, inset] = [width / 2, height - above, LINE / 2];
  const edge = `M${inset} 0V${above}A${a - inset} ${b - inset} 0 0 0 ${width - inset} ${above}V0`;
  return (
    <View style={{ width, height, alignSelf: "center" }}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}><Path d={`${edge}z`} fill={fill} /><Path d={edge} fill="none" stroke={line} strokeWidth={LINE} /></Svg>
      {children}
    </View>
  );
}

/** Puts something with its middle on a point. */
export const at = ({ x, y }: Point, size: number) => ({ position: "absolute", left: x - size / 2, top: y - size / 2, width: size, height: size }) as const;

/** The name below a round button, in a white pill, so that it can be read on any wallpaper. `shift` moves it away from its neighbour. */
export function OvalLabel({ children, isCurrent = false, lines = 1, shift = 0, width = 84 }: { children: string; isCurrent?: boolean; lines?: number; shift?: number; width?: number }) {
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: "100%", left: "50%", width, marginLeft: -width / 2 + shift, marginTop: 3, alignItems: "center" }}>
      <View style={[styles.pill, isCurrent && { backgroundColor: neutral.ink }]}>
        <NativeText numberOfLines={lines} maxFontSizeMultiplier={1.3} style={[styles.label, isCurrent && { color: neutral.surface }]}>{children}</NativeText>
      </View>
    </View>
  );
}

export function RoundButton({ label, size, style, isDisabled, onPress, children }: { label: string; size: number; style: object; isDisabled?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: isDisabled }} disabled={isDisabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [styles.round, { width: size, height: size, borderRadius: size / 2 }, style, pressed && { opacity: 0.8 }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { maxWidth: "100%", borderRadius: 9, paddingHorizontal: 7, paddingVertical: 1, backgroundColor: neutral.surface },
  label: { fontFamily: font, fontSize: 12, lineHeight: 16, fontWeight: "600", textAlign: "center", color: neutral.ink },
  round: { alignItems: "center", justifyContent: "center" },
});
