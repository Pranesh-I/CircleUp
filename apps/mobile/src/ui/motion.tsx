import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Easing, LayoutAnimation, StyleSheet, Text as NativeText, type StyleProp, type TextStyle, View, type ViewStyle } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { rollsOf, scramble } from "./moving-text";
import { useColours } from "./theme";

/**
 * Everything that moves follows the same few rules, see docs/design/dark-and-motion.md. It uses what React Native has itself.
 * Whoever asked the phone for less movement gets none.
 */
export const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

let isCalmNow = false;
const listeners = new Set<() => void>();
const setCalm = (isCalm: boolean) => { isCalmNow = isCalm; listeners.forEach((tell) => tell()); };
void AccessibilityInfo.isReduceMotionEnabled().then(setCalm, () => undefined);
AccessibilityInfo.addEventListener("reduceMotionChanged", setCalm);
export const isCalm = () => isCalmNow;
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useCalm = () => useSyncExternalStore(subscribe, isCalm);

/** From 0 to 1, once, when it appears. */
export function useArrival(duration = 380, delay = 0): Animated.Value {
  const [value] = useState(() => new Animated.Value(isCalmNow ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(value, { toValue: 1, duration: isCalmNow ? 0 : duration, delay: isCalmNow ? 0 : delay, easing: EASE, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [value, duration, delay]);
  return value;
}
/** Follows a state softly: 1 while it is true. */
export function useFollow(isOn: boolean, duration = 240, useNativeDriver = true): Animated.Value {
  const [value] = useState(() => new Animated.Value(isOn ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(value, { toValue: isOn ? 1 : 0, duration: isCalmNow ? 0 : duration, easing: EASE, useNativeDriver });
    animation.start();
    return () => animation.stop();
  }, [value, isOn, duration, useNativeDriver]);
  return value;
}

/** The parts of a page arrive one after the other. */
export function Rise({ delay = 0, style, children }: { delay?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const value = useArrival(420, delay);
  return <Animated.View style={[style, { opacity: value, transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>{children}</Animated.View>;
}

/** Grows to its size once, when it appears. */
export function Pop({ delay = 0, style, children }: { delay?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const [value] = useState(() => new Animated.Value(isCalmNow ? 1 : 0));
  useEffect(() => {
    if (isCalmNow) return;
    const animation = Animated.spring(value, { toValue: 1, delay, speed: 14, bounciness: 9, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [value, delay]);
  return <Animated.View style={[style, { opacity: value.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: "clamp" }), transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }]}>{children}</Animated.View>;
}

/** What is pressed gives way a little. Put `handlers` on the button and `style` around it. */
export function usePressed(to = 0.96) {
  const [value] = useState(() => new Animated.Value(1));
  const go = (toValue: number) => { if (!isCalmNow) Animated.spring(value, { toValue, speed: 40, bounciness: 6, useNativeDriver: true }).start(); };
  return { style: { transform: [{ scale: value }] }, handlers: { onPressIn: () => go(to), onPressOut: () => go(1) } };
}

/** Rings that spread out behind somebody who calls. */
export function Pulse({ size, color }: { size: number; color: string }) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (isCalmNow) return;
    const animation = Animated.loop(Animated.timing(value, { toValue: 1, duration: 1_700, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    animation.start();
    return () => animation.stop();
  }, [value]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: "absolute", width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: color, opacity: value.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.8, 0] }), transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }] }}
    />
  );
}

/** Call it right before something disappears from a list or comes into it: the others glide to their new places. */
export function glide(): void {
  if (!isCalmNow) LayoutAnimation.configureNext({ duration: 300, update: { type: "easeInEaseOut" } });
}

const DIGITS = [..."01234567890123456789"].join("\n");

/** The digits of an amount roll to their places. A screen reader gets the amount as one text. */
export function Odometer({ children: text, style }: { children: string; style: TextStyle & { lineHeight: number } }) {
  const [shown, setShown] = useState({ before: "", text });
  if (shown.text !== text) setShown({ before: shown.text, text });
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={text} style={styles.amount}>
      {rollsOf(shown.before, text).map(({ char, from, to }, i) => (
        from === undefined || to === undefined ? <NativeText key={`${i} ${char}`} maxFontSizeMultiplier={1.2} style={style}>{char}</NativeText> : <Digit key={i} char={char} from={from} to={to} delay={i * 45} style={style} />
      ))}
    </View>
  );
}
function Digit({ char, from, to, delay, style }: { char: string; from: number; to: number; delay: number; style: TextStyle & { lineHeight: number } }) {
  const [value] = useState(() => new Animated.Value(isCalmNow ? to : from));
  useEffect(() => {
    value.setValue(isCalmNow ? to : from);
    const animation = Animated.timing(value, { toValue: to, duration: isCalmNow ? 0 : 750, delay: isCalmNow ? 0 : delay, easing: EASE, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [value, from, to, delay]);
  return (
    <View style={{ height: style.lineHeight, overflow: "hidden" }}>
      {/* The digit itself, unseen: it gives the width. */}
      <NativeText allowFontScaling={false} style={[style, { opacity: 0 }]}>{char}</NativeText>
      <Animated.View style={[styles.strip, { transform: [{ translateY: Animated.multiply(value, -style.lineHeight) }] }]}><NativeText allowFontScaling={false} style={[style, { textAlign: "center" }]}>{DIGITS}</NativeText></Animated.View>
    </View>
  );
}

/** The text for a name that decodes itself once, when it appears. Give the element `accessibilityLabel` with the name itself. */
export function useDecoded(text: string): string {
  const [shown, setShown] = useState({ text: "", drawn: "" });
  useEffect(() => {
    if (isCalmNow || !text.trim()) return;
    const length = [...text].length;
    const steps = Math.ceil(Math.min(900, 320 + length * 28) / 40);
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      if (step >= steps) clearInterval(timer);
      setShown({ text, drawn: step >= steps ? text : scramble(text, Math.floor((step / steps) * length)) });
    }, 40);
    return () => clearInterval(timer);
  }, [text]);
  return shown.text === text ? shown.drawn : text;
}

const MovingPath = Animated.createAnimatedComponent(Path);
const MovingCircle = Animated.createAnimatedComponent(Circle);
/** Draws itself. Decoration: the words next to it say what worked. */
export function CheckMark({ size = 28, color = "#1fb35c", hasCircle = true }: { size?: number; color?: string; hasCircle?: boolean }) {
  const [value] = useState(() => new Animated.Value(isCalmNow ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(value, { toValue: 1, duration: isCalmNow ? 0 : 620, easing: Easing.out(Easing.quad), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [value]);
  const part = (from: number, to: number, length: number) => value.interpolate({ inputRange: [from, to], outputRange: [length, 0], extrapolate: "clamp" });
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {hasCircle && <MovingCircle cx="12" cy="12" r="10" fill={`${color}24`} strokeWidth={2} strokeDasharray="63" strokeDashoffset={part(0, 0.6, 63)} />}
      <MovingPath d="M7.500 12.500l3 3 6-6.500" strokeWidth={2.6} strokeDasharray="14" strokeDashoffset={hasCircle ? part(0.5, 1, 14) : part(0, 0.6, 14)} />
    </Svg>
  );
}

/** Something is on its way here. */
export function Bone({ style }: { style?: StyleProp<ViewStyle> }) {
  const colours = useColours();
  const [value] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    if (isCalmNow) return;
    const step = (toValue: number) => Animated.timing(value, { toValue, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const animation = Animated.loop(Animated.sequence([step(1), step(0.5)]));
    animation.start();
    return () => animation.stop();
  }, [value]);
  return <Animated.View style={[styles.bone, { backgroundColor: colours.tint, opacity: value }, style]} />;
}

/** At the lower edge of a button while it works. Nobody knows how long, so it has no end. */
export function WorkingBar({ color }: { color: string }) {
  const [width, setWidth] = useState(0);
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (isCalmNow) return;
    const animation = Animated.loop(Animated.timing(value, { toValue: 1, duration: 1_100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    animation.start();
    return () => animation.stop();
  }, [value]);
  return (
    <View pointerEvents="none" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.working}>
      <Animated.View style={{ width: "35%", height: 3, borderRadius: 2, backgroundColor: color, transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [-0.35 * width, width] }) }] }} />
    </View>
  );
}

/** Faces that lie on each other and spread out like cards in a hand, once when they appear and again when they are pressed. */
export function FanOut({ children, size }: { children: ReactNode[]; size: number }) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (isCalmNow) return;
    const go = (toValue: number, delay: number) => Animated.timing(value, { toValue, delay, duration: 420, easing: EASE, useNativeDriver: true });
    const animation = Animated.sequence([go(1, 260), go(0, 700)]);
    animation.start();
    return () => animation.stop();
  }, [value]);
  const overlap = size * 0.34;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: "row", paddingRight: Math.round(overlap * 0.6 * (children.length - 1)) }}>
      {children.map((child, i) => (
        <Animated.View
          key={i} style={{
            marginLeft: i ? -overlap : 0, zIndex: i,
            transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [0, i * overlap * 0.6] }) }, { rotate: value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${(i - (children.length - 1) / 2) * 7}deg`] }) }],
          }}
        >
          {child}
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { flexDirection: "row", alignSelf: "flex-start" },
  strip: { position: "absolute", top: 0, left: 0, right: 0 },
  bone: { height: 14, borderRadius: 7 },
  working: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, overflow: "hidden" },
});
