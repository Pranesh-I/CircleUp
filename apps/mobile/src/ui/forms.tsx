import { type ReactNode, useState } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { Pop, WorkingBar } from "./motion";
import { useAction } from "./use-action";
import { Button, ErrorNote, Text } from "./parts";
import { EDGE, font, radius, useColours } from "./theme";

/** The label stays visible, the hint is below it, and the error says what to enter. */
export function Field({ label, hint, error, ...input }: Omit<TextInputProps, "style"> & { label: string; hint?: string; error?: string }) {
  const colours = useColours();
  const [isFocused, setFocused] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <Text kind="label">{label}</Text>
      {hint && <Text kind="extra">{hint}</Text>}
      <TextInput
        accessibilityLabel={label} accessibilityHint={[hint, error].filter(Boolean).join(" ")} {...input}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={{
          minHeight: 48, borderRadius: radius.control, borderWidth: error || isFocused ? 2 : 1, borderColor: error ? colours.danger : isFocused ? colours.accent : colours.field,
          paddingHorizontal: 12, paddingVertical: 10, fontFamily: font, fontSize: 16, color: colours.ink, backgroundColor: colours.surface, textAlignVertical: input.multiline ? "top" : "center",
        }}
      />
      {error && <Text tone="danger" accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
}

/** Above the page, with a way out. */
export function Dialog({ title, isOpen, isBusy = false, dismiss = "Cancel", onClose, children }: { title: string; isOpen: boolean; isBusy?: boolean; dismiss?: string; onClose: () => void; children: ReactNode }) {
  const colours = useColours();
  const close = () => { if (!isBusy) onClose(); };
  return (
    <Modal visible={isOpen} transparent statusBarTranslucent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: "center", padding: EDGE, backgroundColor: "#0b0a1099" }}>
        <Pop style={{ maxHeight: "90%" }}>
          <View accessibilityViewIsModal style={{ flexShrink: 1, borderRadius: radius.groupRow, backgroundColor: colours.surface }}>
            <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
              <Text kind="heading">{title}</Text>
              {children}
              <Button kind="ordinary" label={dismiss} isDisabled={isBusy} onPress={close} />
            </ScrollView>
          </View>
        </Pop>
      </View>
    </Modal>
  );
}

const HOLD_MS = 900;
/** For what cannot be undone: it fills up while it is held, and only a full one counts. A screen reader activates it as usual. */
export function HoldButton({ label, busyLabel, isBusy, onHold }: { label: string; busyLabel: string; isBusy: boolean; onHold: () => void }) {
  const colours = useColours();
  const [filled] = useState(() => new Animated.Value(0));
  const go = (toValue: number, duration: number, then?: () => void) => Animated.timing(filled, { toValue, duration, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => { if (finished) then?.(); });
  const perform = () => { filled.setValue(0); onHold(); };
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityRole="button" accessibilityState={{ busy: isBusy, disabled: isBusy }} disabled={isBusy} accessibilityActions={[{ name: "activate" }]} onAccessibilityAction={() => { if (!isBusy) perform(); }}
        onPressIn={() => go(1, HOLD_MS, perform)} onPressOut={() => go(0, 180)} pressRetentionOffset={30}
        style={{ minHeight: 50, borderRadius: radius.control, borderWidth: 1, borderColor: colours.danger, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: colours.surface }}
      >
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colours.dangerTint, transformOrigin: "left", transform: [{ scaleX: filled }] }]} />
        <Text kind="label" tone="danger">{isBusy ? busyLabel : label}</Text>
        {isBusy && <WorkingBar color={colours.danger} />}
      </Pressable>
      {!isBusy && <Text kind="extra" importantForAccessibility="no" style={{ textAlign: "center" }}>Press and hold</Text>}
    </View>
  );
}

interface Confirmation<T> {
  title: string; explanation: string; confirm: string; confirming: string; kind?: "danger" | "ordinary"; /** Has to be held. */ isHeld?: boolean; messages?: Record<string, string>;
  perform: (key: string) => Promise<T>; onDone: () => void;
}
/** Asks before something that ends or removes, and says what will happen. */
export function ConfirmDialog<T>({ isOpen, onClose, title, explanation, confirm, confirming, kind = "danger", isHeld = false, messages, perform, onDone }: Confirmation<T> & { isOpen: boolean; onClose: () => void }) {
  const action = useAction((_: null, key) => perform(key));
  const start = () => void action.run(null, () => { onClose(); onDone(); });
  return (
    <Dialog title={title} isOpen={isOpen} isBusy={action.isPending} onClose={onClose}>
      <Text>{explanation}</Text>
      {isOpen && <ErrorNote error={action.error} messages={messages} />}
      {isHeld ? <HoldButton label={confirm} busyLabel={confirming} isBusy={action.isPending} onHold={start} />
        : <Button kind={kind === "danger" ? "danger" : "main"} label={confirm} busyLabel={confirming} isBusy={action.isPending} onPress={start} />}
    </Dialog>
  );
}

export function ConfirmButton<T>({ label, spoken, ...rest }: Confirmation<T> & { label: string; spoken?: string }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <Button kind={rest.kind ?? "danger"} label={label} spoken={spoken} onPress={() => setOpen(true)} />
      <ConfirmDialog {...rest} isOpen={isOpen} onClose={() => setOpen(false)} />
    </>
  );
}
