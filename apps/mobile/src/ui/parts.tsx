import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch as NativeSwitch, Text as NativeText, type TextProps, View } from "react-native";
import { describeError } from "@/lib/api/errors";
import { faceNumber, initialsOf } from "@/lib/face";
import { EDGE, faceInk, faces, font, useColours } from "./theme";

const TEXT = {
  title: { fontSize: 28, lineHeight: 32, fontWeight: "700" }, heading: { fontSize: 20, lineHeight: 26, fontWeight: "700" },
  body: { fontSize: 17, lineHeight: 25, fontWeight: "400" }, label: { fontSize: 17, lineHeight: 25, fontWeight: "600" }, extra: { fontSize: 16, lineHeight: 23, fontWeight: "400" },
} as const;

export function Text({ kind = "body", tone, style, ...rest }: TextProps & { kind?: keyof typeof TEXT; tone?: "accent" | "danger" | "warn" }) {
  const colours = useColours();
  const isHeading = kind === "title" || kind === "heading";
  return (
    <NativeText
      accessibilityRole={isHeading ? "header" : undefined} {...rest}
      style={[TEXT[kind], { fontFamily: font, color: tone ? colours[tone] : kind === "extra" ? colours.muted : colours.ink }, style]}
    />
  );
}

export function Page({ children, footer, refreshControl }: { children: ReactNode; footer?: ReactNode; refreshControl?: React.ComponentProps<typeof ScrollView>["refreshControl"] }) {
  const colours = useColours();
  return (
    <View style={{ flex: 1, backgroundColor: colours.page }}>
      <ScrollView contentContainerStyle={{ padding: EDGE, paddingBottom: 32, gap: 16 }} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>{children}</ScrollView>
      {footer && <View style={{ padding: EDGE, borderTopWidth: 1, borderColor: colours.line, gap: 12 }}>{footer}</View>}
    </View>
  );
}

export function Button({ label, busyLabel, kind = "main", isBusy = false, isDisabled = false, onPress }: {
  label: string; busyLabel?: string; kind?: "main" | "ordinary" | "danger"; isBusy?: boolean; isDisabled?: boolean; onPress: () => void;
}) {
  const colours = useColours();
  const isMain = kind === "main" && !isBusy;
  const text = isMain ? colours.onAccent : kind === "danger" ? colours.danger : colours.ink;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ busy: isBusy, disabled: isBusy || isDisabled }} disabled={isBusy || isDisabled} onPress={onPress}
      style={({ pressed }) => [styles.button, {
        backgroundColor: isMain ? colours.accent : isBusy || pressed ? colours.side : colours.page,
        borderColor: isMain ? colours.accent : kind === "danger" ? colours.danger : colours.field, borderStyle: isBusy || isDisabled ? "dashed" : "solid",
      }]}
    >
      <Text kind="label" style={{ color: text, textAlign: "center" }}>{isBusy ? busyLabel ?? label : label}</Text>
    </Pressable>
  );
}

export function Row({ title, extra, face, end, onPress }: { title: string; extra?: string; face?: ReactNode; end?: ReactNode; onPress?: () => void }) {
  const colours = useColours();
  const content = (
    <>
      {face}
      <View style={{ flex: 1 }}>
        <Text kind="label" tone={onPress ? "accent" : undefined}>{title}</Text>
        {extra ? <Text kind="extra">{extra}</Text> : null}
      </View>
      {end}
    </>
  );
  const style = [styles.row, { borderColor: colours.line }];
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [style, pressed && { backgroundColor: colours.side }]}>{content}</Pressable> : <View style={style}>{content}</View>;
}

/** The person's name must stand next to it. */
export function Face({ accountId, name, size = 40 }: { accountId: string; name: string; size?: 32 | 40 | 72 | 210 }) {
  const colours = useColours();
  const initials = initialsOf(name);
  return (
    <View
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: initials ? faces[faceNumber(accountId) - 1] : colours.tint }]}
    >
      <NativeText allowFontScaling={false} style={{ fontFamily: font, fontWeight: "700", fontSize: { 32: 14, 40: 16, 72: 28, 210: 80 }[size], color: initials ? faceInk : colours.ink }}>{initials || "?"}</NativeText>
    </View>
  );
}

export function Note({ tone = "info", children }: { tone?: "info" | "warn" | "danger"; children: ReactNode }) {
  const colours = useColours();
  const [background, text] = tone === "danger" ? [colours.dangerTint, colours.danger] : tone === "warn" ? [colours.warnTint, colours.warn] : [colours.tint, colours.ink];
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: background, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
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
      <View pointerEvents="none"><NativeSwitch value={isOn} disabled={isDisabled} trackColor={{ true: colours.accent, false: colours.muted }} thumbColor={colours.page} /></View>
    </Pressable>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  const colours = useColours();
  return <View accessibilityLiveRegion="polite" style={styles.loading}><ActivityIndicator color={colours.accent} /><Text kind="extra">{label}</Text></View>;
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 8, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, justifyContent: "center" },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1 },
  face: { alignItems: "center", justifyContent: "center" },
  loading: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16 },
});
