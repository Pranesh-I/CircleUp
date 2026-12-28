import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, type GestureResponderEvent, Pressable, ScrollView, StyleSheet, Text as NativeText, type TextProps, View } from "react-native";
import { GroupHeader, GroupStatus, type Section } from "@/groups/frame";
import { describeError } from "@/lib/api/errors";
import { initialsOf } from "@/lib/face";
import { groupColours, ownColour } from "./colours";
import { Icon, type IconName } from "./icons";
import { Bone, Pop, Rise, useArrival, useFollow, usePressed, WorkingBar } from "./motion";
import { display, EDGE, font, radius, useColours } from "./theme";

const TEXT = {
  title: { fontFamily: display, fontSize: 30, lineHeight: 37, fontWeight: "800" }, heading: { fontFamily: display, fontSize: 19, lineHeight: 26, fontWeight: "700" },
  body: { fontFamily: font, fontSize: 15, lineHeight: 22, fontWeight: "400" }, label: { fontFamily: font, fontSize: 15, lineHeight: 22, fontWeight: "600" }, extra: { fontFamily: font, fontSize: 14, lineHeight: 20, fontWeight: "400" },
  amount: { fontFamily: display, fontSize: 34, lineHeight: 42, fontWeight: "800" },
} as const;

export function Text({ kind = "body", tone, style, ...rest }: TextProps & { kind?: keyof typeof TEXT; tone?: "accent" | "danger" | "warn" }) {
  const colours = useColours();
  const isHeading = kind === "title" || kind === "heading";
  return (
    <NativeText
      accessibilityRole={isHeading ? "header" : undefined} {...rest}
      style={[TEXT[kind], { color: tone ? colours[tone] : kind === "extra" ? colours.muted : colours.ink }, style]}
    />
  );
}

/**
 * `section` puts the half oval of the group on top. It scrolls away with the page. With `endKey` the page starts at its end, like a chat, and
 * goes there again when the key changes. What is added above does not move what somebody looks at.
 */
export function Page({ children, footer, refreshControl, section, endKey, ref }: {
  children: ReactNode; footer?: ReactNode; refreshControl?: React.ComponentProps<typeof ScrollView>["refreshControl"]; section?: Section; endKey?: string; ref?: Ref<React.ComponentRef<typeof ScrollView>>;
}) {
  const colours = useColours();
  const own = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const place = useRef({ isAtEnd: false, y: 0, height: 0 });
  useEffect(() => {
    if (endKey === undefined) return;
    place.current.isAtEnd = true;
    own.current?.scrollToEnd({ animated: false });
  }, [endKey]);
  const atEnd: Partial<React.ComponentProps<typeof ScrollView>> = endKey === undefined ? { ref } : {
    ref: own, scrollEventThrottle: 32,
    onScroll: ({ nativeEvent }) => { place.current.y = nativeEvent.contentOffset.y; },
    onScrollBeginDrag: () => { place.current.isAtEnd = false; },
    onContentSizeChange: (_, height) => {
      const grown = height - place.current.height;
      place.current.height = height;
      if (place.current.isAtEnd) own.current?.scrollToEnd({ animated: false });
      else if (grown > 0) own.current?.scrollTo({ y: place.current.y + grown, animated: false });
    },
  };
  return (
    <View style={{ flex: 1, backgroundColor: colours.page }}>
      <ScrollView {...atEnd} contentContainerStyle={{ paddingBottom: 28 }} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
        {section && <GroupHeader current={section} />}
        <View style={{ padding: EDGE, paddingTop: section ? 8 : EDGE, gap: 16 }}>{section && <GroupStatus />}{children}</View>
      </ScrollView>
      {footer && <View style={{ padding: EDGE, borderTopWidth: 1, borderColor: colours.line, gap: 12 }}>{footer}</View>}
    </View>
  );
}

/** White, with a thin line in the colour of the page. It rises to its place. */
export function Card({ children, delay }: { children: ReactNode; delay?: number }) {
  const colours = useColours();
  return <Rise delay={delay} style={[styles.card, { backgroundColor: colours.surface, borderColor: colours.line }]}>{children}</Rise>;
}

/** In place of a list with nothing in it. */
export function Empty({ icon, children }: { icon: IconName; children: ReactNode }) {
  const colours = useColours();
  return (
    <View style={styles.empty}>
      <Pop style={[styles.emptyIcon, { backgroundColor: colours.tint }]}><Icon name={icon} size={24} color={colours.accent} /></Pop>
      <Text style={{ flex: 1, color: colours.muted }}>{children}</Text>
    </View>
  );
}

/** The two halves are two pages. The mark slides over from the one that was pressed on. */
let cameFrom: 0 | 1 | undefined;

/** Two halves of one section, like "Who owes" and "Add expense". */
export function Halves({ options, current, onChoose }: { options: readonly [string, string]; current: 0 | 1; onChoose: (index: 0 | 1) => void }) {
  const colours = useColours();
  const [width, setWidth] = useState(0);
  const [start] = useState(() => { const from = cameFrom ?? current; cameFrom = undefined; return from; });
  const arrival = useArrival(320);
  return (
    <View accessibilityRole="tablist" onLayout={(event) => setWidth((event.nativeEvent.layout.width - 10) / 2)} style={[styles.halves, { backgroundColor: colours.surface, borderColor: colours.line }]}>
      {width > 0 && <Animated.View style={[styles.chosen, { width, backgroundColor: colours.ink, transform: [{ translateX: arrival.interpolate({ inputRange: [0, 1], outputRange: [start * width, current * width] }) }] }]} />}
      {options.map((label, i) => {
        const isCurrent = i === current;
        return (
          <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: isCurrent }} onPress={() => { if (!isCurrent) { cameFrom = current; onChoose(i as 0 | 1); } }} style={styles.half}>
            <Text kind="label" numberOfLines={1} style={isCurrent && { color: colours.surface }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** `spoken` says more than a short label, for a screen reader. */
export function Button({ label, spoken, busyLabel, kind = "main", icon, isBusy = false, isDisabled = false, onPress }: {
  label: string; spoken?: string; busyLabel?: string; kind?: "main" | "ordinary" | "danger"; icon?: IconName; isBusy?: boolean; isDisabled?: boolean; onPress: () => void;
}) {
  const colours = useColours();
  const pressed = usePressed();
  const isMain = kind === "main";
  const text = isMain ? colours.onFill : kind === "danger" ? colours.danger : colours.ink;
  return (
    <Animated.View style={pressed.style}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ busy: isBusy, disabled: isBusy || isDisabled }} disabled={isBusy || isDisabled} onPress={onPress} {...pressed.handlers}
        style={({ pressed: isPressed }) => [styles.button, {
          backgroundColor: isMain ? colours.fill : isPressed ? colours.side : colours.surface, opacity: isDisabled && !isBusy ? 0.5 : 1,
          borderColor: isMain ? colours.fill : kind === "danger" ? colours.danger : colours.field,
        }]}
      >
        {icon && !isBusy && <Icon name={icon} size={18} color={text} />}
        <Text kind="label" style={{ color: text, textAlign: "center", flexShrink: 1 }}>{isBusy ? busyLabel ?? label : label}</Text>
        {isBusy && <WorkingBar color={text} />}
      </Pressable>
    </Animated.View>
  );
}

export function Row({ title, extra, face, end, onPress }: { title: string; extra?: string; face?: ReactNode; end?: ReactNode; onPress?: () => void }) {
  const colours = useColours();
  const content = (
    <>
      {face}
      <View style={{ flex: 1 }}>
        <Text kind="label">{title}</Text>
        {extra ? <Text kind="extra">{extra}</Text> : null}
      </View>
      {end}
      {onPress && !end ? <Icon name="next" size={16} color={colours.muted} /> : null}
    </>
  );
  const style = [styles.row, { borderColor: colours.line }];
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [style, pressed && { backgroundColor: colours.side }]}>{content}</Pressable> : <View style={style}>{content}</View>;
}

/** The person's name must stand next to it. `isColoured` gives it the person's own colour, the same everywhere. */
export function Face({ accountId, name, size = 40, isColoured = size > 40 }: { accountId: string; name: string; size?: 32 | 40 | 72 | 120; isColoured?: boolean }) {
  const colours = useColours();
  const initials = initialsOf(name);
  const own = groupColours[ownColour(accountId)];
  const isLarge = size > 40;
  return (
    <View
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: isColoured ? own.main : colours.tint, borderWidth: isColoured ? 0 : 1, borderColor: colours.line }]}
    >
      <NativeText allowFontScaling={false} style={{ fontFamily: isLarge ? display : font, fontWeight: isLarge ? "800" : "700", fontSize: { 32: 12, 40: 14, 72: 27, 120: 46 }[size], color: isColoured ? own.onMain : colours.ink }}>{initials || "?"}</NativeText>
    </View>
  );
}

export function Note({ tone = "info", children }: { tone?: "info" | "warn" | "danger"; children: ReactNode }) {
  const colours = useColours();
  const [background, text] = tone === "danger" ? [colours.dangerTint, colours.danger] : tone === "warn" ? [colours.warnTint, colours.warn] : [colours.tint, colours.ink];
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: background, borderRadius: radius.control, paddingHorizontal: 14, paddingVertical: 11 }}>
      <Text style={{ color: text }}>{children}</Text>
    </View>
  );
}

export function ErrorNote({ error, messages }: { error: unknown; messages?: Record<string, string> }) {
  if (error === undefined) return null;
  return <Note tone="danger">{messages?.[(error as { reason?: string }).reason ?? ""] ?? describeError(error)}</Note>;
}

/** The whole row can be pressed. */
export function Switch({ label, isOn, isDisabled, onChange }: { label: string; isOn: boolean; isDisabled?: boolean; onChange: (isOn: boolean, event: GestureResponderEvent) => void }) {
  const colours = useColours();
  const value = useFollow(isOn, 220);
  return (
    <Pressable
      accessible accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: isOn, disabled: isDisabled }} disabled={isDisabled} onPress={(event) => onChange(!isOn, event)}
      style={[styles.row, { minHeight: 56, borderColor: colours.line, opacity: isDisabled ? 0.5 : 1 }]}
    >
      <Text kind="label" style={{ flex: 1 }}>{label}</Text>
      <Text kind="extra">{isOn ? "On" : "Off"}</Text>
      <View style={[styles.track, { backgroundColor: colours.field }]}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colours.accent, opacity: value }]} />
        <Animated.View style={[styles.knob, { backgroundColor: colours.surface, transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }]} />
      </View>
    </Pressable>
  );
}

/** The shape of a list that is on its way, or a few words where only a little is missing. */
export function Loading({ label }: { label?: string }) {
  const colours = useColours();
  if (!label) {
    return (
      <View accessible accessibilityLabel="Loading" accessibilityLiveRegion="polite" style={{ gap: 18, paddingVertical: 8 }}>
        {[0.62, 0.48, 0.7].map((width) => (
          <View key={width} style={styles.shape}><Bone style={styles.shapeFace} /><View style={{ flex: 1, gap: 9 }}><Bone style={{ width: `${width * 100}%` }} /><Bone style={{ width: `${width * 60}%`, height: 11 }} /></View></View>
        ))}
      </View>
    );
  }
  return <View accessibilityLiveRegion="polite" style={styles.loading}><ActivityIndicator color={colours.accent} /><Text kind="extra">{label}</Text></View>;
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 14 },
  halves: { flexDirection: "row", borderWidth: 1, borderRadius: 26, padding: 4 },
  half: { flex: 1, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1 },
  chosen: { position: "absolute", left: 4, top: 4, bottom: 4, borderRadius: 22 },
  track: { width: 50, height: 30, borderRadius: 15, padding: 4, overflow: "hidden" },
  knob: { width: 22, height: 22, borderRadius: 11 },
  empty: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 4 },
  emptyIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  shape: { flexDirection: "row", alignItems: "center", gap: 12 },
  shapeFace: { width: 40, height: 40, borderRadius: 20 },
  face: { alignItems: "center", justifyContent: "center" },
  loading: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16 },
});
