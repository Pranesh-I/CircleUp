import type { ReactNode, Ref } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch as NativeSwitch, Text as NativeText, type TextProps, View } from "react-native";
import { GroupHeader, GroupStatus, type Section } from "@/groups/frame";
import { describeError } from "@/lib/api/errors";
import { initialsOf } from "@/lib/face";
import { groupColours, ownColour } from "./colours";
import { Icon, type IconName } from "./icons";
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

/** `section` puts the half oval of the group on top. It scrolls away with the page. */
export function Page({ children, footer, refreshControl, section, ref }: {
  children: ReactNode; footer?: ReactNode; refreshControl?: React.ComponentProps<typeof ScrollView>["refreshControl"]; section?: Section; ref?: Ref<React.ComponentRef<typeof ScrollView>>;
}) {
  const colours = useColours();
  return (
    <View style={{ flex: 1, backgroundColor: colours.page }}>
      <ScrollView ref={ref} contentContainerStyle={{ paddingBottom: 28 }} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
        {section && <GroupHeader current={section} />}
        <View style={{ padding: EDGE, paddingTop: section ? 8 : EDGE, gap: 16 }}>{section && <GroupStatus />}{children}</View>
      </ScrollView>
      {footer && <View style={{ padding: EDGE, borderTopWidth: 1, borderColor: colours.line, gap: 12 }}>{footer}</View>}
    </View>
  );
}

/** White, with a thin line in the colour of the page. */
export function Card({ children }: { children: ReactNode }) {
  const colours = useColours();
  return <View style={[styles.card, { backgroundColor: colours.surface, borderColor: colours.line }]}>{children}</View>;
}

/** Two halves of one section, like "Who owes" and "Add expense". */
export function Halves({ options, current, onChoose }: { options: readonly [string, string]; current: 0 | 1; onChoose: (index: 0 | 1) => void }) {
  const colours = useColours();
  return (
    <View accessibilityRole="tablist" style={[styles.halves, { backgroundColor: colours.surface, borderColor: colours.line }]}>
      {options.map((label, i) => {
        const isCurrent = i === current;
        return (
          <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: isCurrent }} onPress={() => { if (!isCurrent) onChoose(i as 0 | 1); }} style={[styles.half, isCurrent && { backgroundColor: colours.ink }]}>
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
  const isMain = kind === "main" && !isBusy;
  const text = isMain ? colours.onFill : kind === "danger" ? colours.danger : colours.ink;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ busy: isBusy, disabled: isBusy || isDisabled }} disabled={isBusy || isDisabled} onPress={onPress}
      style={({ pressed }) => [styles.button, {
        backgroundColor: isMain ? colours.fill : isBusy || pressed ? colours.side : colours.surface, opacity: isMain && pressed ? 0.85 : 1,
        borderColor: kind === "danger" ? colours.danger : colours.field, borderStyle: isBusy || isDisabled ? "dashed" : "solid",
      }]}
    >
      {icon && !isBusy && <Icon name={icon} size={18} color={text} />}
      <Text kind="label" style={{ color: text, textAlign: "center", flexShrink: 1 }}>{isBusy ? busyLabel ?? label : label}</Text>
    </Pressable>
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

/** The person's name must stand next to it. The large ones have a colour of their own, the same everywhere. */
export function Face({ accountId, name, size = 40 }: { accountId: string; name: string; size?: 32 | 40 | 72 | 120 }) {
  const colours = useColours();
  const initials = initialsOf(name);
  const own = groupColours[ownColour(accountId)];
  const isLarge = size > 40;
  return (
    <View
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: isLarge ? own.main : colours.tint, borderWidth: isLarge ? 0 : 1, borderColor: colours.line }]}
    >
      <NativeText allowFontScaling={false} style={{ fontFamily: isLarge ? display : font, fontWeight: isLarge ? "800" : "700", fontSize: { 32: 12, 40: 14, 72: 27, 120: 46 }[size], color: isLarge ? own.onMain : colours.ink }}>{initials || "?"}</NativeText>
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
export function Switch({ label, isOn, isDisabled, onChange }: { label: string; isOn: boolean; isDisabled?: boolean; onChange: (isOn: boolean) => void }) {
  const colours = useColours();
  return (
    <Pressable
      accessible accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: isOn, disabled: isDisabled }} disabled={isDisabled} onPress={() => onChange(!isOn)}
      style={[styles.row, { minHeight: 56, borderColor: colours.line }]}
    >
      <Text kind="label" style={{ flex: 1 }}>{label}</Text>
      <Text kind="extra">{isOn ? "On" : "Off"}</Text>
      <View pointerEvents="none"><NativeSwitch value={isOn} disabled={isDisabled} trackColor={{ true: colours.accent, false: colours.muted }} thumbColor={colours.surface} /></View>
    </Pressable>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  const colours = useColours();
  return <View accessibilityLiveRegion="polite" style={styles.loading}><ActivityIndicator color={colours.accent} /><Text kind="extra">{label}</Text></View>;
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 14 },
  halves: { flexDirection: "row", borderWidth: 1, borderRadius: 26, padding: 4 },
  half: { flex: 1, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1 },
  face: { alignItems: "center", justifyContent: "center" },
  loading: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16 },
});
