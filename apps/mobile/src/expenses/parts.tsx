import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentProps, type ReactNode, useState } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Section } from "@/groups/frame";
import { formatDate } from "@/lib/format";
import { Button, ErrorNote, Page, Text } from "@/ui/parts";
import { EDGE, font, radius, useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import { isRefusal } from "./pages";

/** What expenses and events need and src/ui/parts does not have yet. */

/** A page with its title, except in a tab, which has its own. Pulling it down reads it again. The keyboard never covers a field. */
export function Screen({ title, section, reload, children }: { title?: string; section?: Section; reload?: () => Promise<void>; children: ReactNode }) {
  const colours = useColours();
  const headerHeight = useHeaderHeight();
  const [isPulled, setPulled] = useState(false);
  const pull = () => {
    setPulled(true);
    void reload?.().finally(() => setPulled(false));
  };
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1, backgroundColor: colours.page }}>
      {title !== undefined && !section && <Stack.Screen options={{ title }} />}
      <Page section={section} refreshControl={reload && <RefreshControl refreshing={isPulled} onRefresh={pull} colors={[colours.accent]} tintColor={colours.accent} progressBackgroundColor={colours.surface} />}>{children}</Page>
    </KeyboardAvoidingView>
  );
}

/** Why something could not be shown, with the way out. */
export function Problem({ error, messages, onRetry }: { error: unknown; messages?: Record<string, string>; onRetry: () => Promise<void> }) {
  const retry = useAction(onRetry);
  if (error === undefined) return null;
  return (
    <>
      <ErrorNote error={error} messages={messages} />
      <Button kind="ordinary" label="Try again" busyLabel="Loading" isBusy={retry.isPending} onPress={() => void retry.run(undefined)} />
    </>
  );
}

export function Badge({ children }: { children: string }) {
  const colours = useColours();
  return <View style={[styles.badge, { backgroundColor: colours.tint }]}><Text style={styles.badgeText}>{children}</Text></View>;
}

function Labelled({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text kind="label">{label}</Text>
      {hint ? <Text kind="extra">{hint}</Text> : null}
      {children}
      {error ? <Text tone="danger" accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
}

const describe = (hint?: string, error?: string) => [error, hint].filter(Boolean).join(" ") || undefined;

export function Field({ label, hint, error, multiline, style, ...rest }: ComponentProps<typeof TextInput> & { label: string; hint?: string; error?: string }) {
  const colours = useColours();
  return (
    <Labelled label={label} hint={hint} error={error}>
      <TextInput
        accessibilityLabel={label} accessibilityHint={describe(hint, error)} multiline={multiline} autoComplete="off" selectionColor={colours.accent} {...rest}
        style={[styles.input, { color: colours.ink, backgroundColor: colours.surface, borderColor: error ? colours.danger : colours.field, borderWidth: error ? 2 : 1 }, multiline && styles.lines, style]}
      />
    </Labelled>
  );
}

/** Looks like a field, and opens something to choose from. */
function FieldButton({ label, hint, error, value, onPress }: { label: string; hint?: string; error?: string; value: string; onPress: () => void }) {
  const colours = useColours();
  return (
    <Labelled label={label} hint={hint} error={error}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityHint={describe(hint, error)} onPress={onPress}
        style={({ pressed }) => [styles.input, styles.choose, { backgroundColor: pressed ? colours.side : colours.surface, borderColor: error ? colours.danger : colours.field, borderWidth: error ? 2 : 1 }]}
      >
        <Text style={styles.grow}>{value}</Text>
        <Text tone="accent" kind="label">Choose</Text>
      </Pressable>
    </Labelled>
  );
}

/** One of several, or on and off. The whole row can be pressed. */
export function Choice({ label, end, isChosen, isOne = false, onPress }: { label: string; end?: string; isChosen: boolean; isOne?: boolean; onPress: () => void }) {
  const colours = useColours();
  return (
    <Pressable accessibilityRole={isOne ? "radio" : "checkbox"} accessibilityState={{ checked: isChosen }} onPress={onPress} style={({ pressed }) => [styles.choice, pressed && { backgroundColor: colours.side }]}>
      <View style={[styles.mark, { borderRadius: isOne ? 12 : 6, borderColor: isChosen ? colours.accent : colours.field, backgroundColor: isChosen && !isOne ? colours.accent : colours.surface }]}>
        {isChosen && (isOne ? <View style={[styles.dot, { backgroundColor: colours.accent }]} /> : <View style={[styles.tick, { borderColor: colours.surface }]} />)}
      </View>
      <Text kind={isChosen ? "label" : "body"} style={styles.grow}>{label}</Text>
      {end ? <Text kind="label">{end}</Text> : null}
    </Pressable>
  );
}

export interface Option { value: string; label: string }
const SEARCH_FROM = 12;

/** One of a longer list, on a page of its own. */
export function Select({ label, hint, error, value, options, onChange }: { label: string; hint?: string; error?: string; value: string; options: Option[]; onChange: (value: string) => void }) {
  const colours = useColours();
  const insets = useSafeAreaInsets();
  const [isOpen, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? options.filter((o) => words.every((word) => o.label.toLowerCase().includes(word))) : options;
  const close = () => {
    setOpen(false);
    setSearch("");
  };
  return (
    <>
      <FieldButton label={label} hint={hint} error={error} value={options.find((o) => o.value === value)?.label ?? value} onPress={() => setOpen(true)} />
      <Modal visible={isOpen} animationType="none" onRequestClose={close}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colours.page, paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View style={styles.top}>
            <Text kind="heading">{label}</Text>
            {options.length > SEARCH_FROM && <Field label="Search" value={search} onChangeText={setSearch} autoCorrect={false} />}
          </View>
          <FlatList
            data={found} keyExtractor={(o) => o.value} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE }} style={styles.grow}
            ListEmptyComponent={<Text>Nothing matches.</Text>}
            renderItem={({ item }) => <Choice isOne label={item.label} isChosen={item.value === value} onPress={() => { onChange(item.value); close(); }} />}
          />
          <View style={styles.top}><Button kind="ordinary" label="Cancel" onPress={close} /></View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

/** Today on this phone's clock. */
const today = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/**
 * A day (`2026-12-26`) or a time of day (`18:30`), as clocks show it. The picker works in UTC with these numbers, so that the phone's own
 * time zone never moves them.
 */
export function WallField({ mode, label, hint, error, value, empty, initial, onChange }: {
  mode: "date" | "time"; label: string; hint?: string; error?: string; value: string; empty: string;
  /** Where the picker starts while there is no value: otherwise today, or noon. */
  initial?: string; onChange: (value: string) => void;
}) {
  const [isOpen, setOpen] = useState(false);
  const shown = value || initial || (mode === "date" ? today() : "12:00");
  const at = new Date(mode === "date" ? `${shown}T12:00:00Z` : `2026-01-01T${shown}:00Z`);
  const choose = (date: Date) => onChange(mode === "date" ? date.toISOString().slice(0, 10) : date.toISOString().slice(11, 16));
  const options = {
    value: at, mode, timeZoneName: "UTC", onValueChange: (_: unknown, date: Date) => choose(date), ...(mode === "date" && { minimumDate: new Date("1970-01-01T12:00:00Z") }),
  };
  return (
    <>
      <FieldButton
        label={label} hint={hint} error={error} value={!value ? empty : mode === "date" ? formatDate(at.toISOString()) : value}
        onPress={() => (Platform.OS === "android" ? DateTimePickerAndroid.open({ ...options, is24Hour: true }) : setOpen(!isOpen))}
      />
      {isOpen && <DateTimePicker {...options} display="spinner" />}
    </>
  );
}

/** A button for something that cannot simply be undone. It asks first and says what will happen. */
export function ConfirmAction({ label, kind = "danger", title, children, confirm, confirming, dismiss = "Cancel", messages, perform, onDone, onRefused }: {
  label: string; kind?: "main" | "ordinary" | "danger"; title: string;
  /** The consequences. */
  children: string;
  confirm: string; confirming: string;
  /** The way out, where "Cancel" could be misunderstood. */
  dismiss?: string;
  messages?: Record<string, string>; perform: (key: string) => Promise<unknown>; onDone: () => void;
  /** After the API said no and the person has read why: this page is probably out of date. */
  onRefused: () => void;
}) {
  const colours = useColours();
  const [isOpen, setOpen] = useState(false);
  const [isDone, setDone] = useState(false);
  const [wasRefused, setRefused] = useState(false);
  const act = useAction((_: null, key) => perform(key).catch((error: unknown) => {
    setRefused(isRefusal(error));
    throw error;
  }));
  const close = () => {
    if (act.isPending) return;
    setOpen(false);
    if (wasRefused) onRefused();
  };
  const start = () => void act.run(null, () => {
    setDone(true); // Stays switched off until the page shows the new state.
    setOpen(false);
    onDone();
  });
  return (
    <>
      <Button kind={kind} label={label} isDisabled={isDone} onPress={() => setOpen(true)} />
      <Modal visible={isOpen} transparent animationType="none" onRequestClose={close}>
        <View style={styles.shade}>
          <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colours.surface }]}>
            <ScrollView contentContainerStyle={styles.dialogContent}>
              <Text kind="heading">{title}</Text>
              <Text>{children}</Text>
              <ErrorNote error={act.error} messages={messages} />
              <Button kind={kind === "danger" ? "danger" : "main"} label={confirm} busyLabel={confirming} isBusy={act.isPending} onPress={start} />
              <Button kind="ordinary" label={dismiss} isDisabled={act.isPending} onPress={close} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "center" },
  badgeText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  field: { gap: 4 },
  input: { minHeight: 48, borderRadius: radius.control, paddingHorizontal: 12, paddingVertical: 10, fontFamily: font, fontSize: 16 },
  lines: { minHeight: 120, textAlignVertical: "top" },
  choose: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  choice: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  mark: { width: 24, height: 24, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  dot: { width: 12, height: 12, borderRadius: 6 },
  tick: { width: 7, height: 12, borderRightWidth: 2, borderBottomWidth: 2, transform: [{ rotate: "45deg" }], marginTop: -3 },
  top: { padding: EDGE, gap: 12 },
  shade: { flex: 1, justifyContent: "center", padding: EDGE, backgroundColor: "rgba(0, 0, 0, 0.5)" },
  dialog: { borderRadius: radius.groupRow, maxHeight: "90%" },
  dialogContent: { padding: 20, gap: 16 },
});
