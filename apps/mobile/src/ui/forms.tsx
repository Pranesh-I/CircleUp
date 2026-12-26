import { type ReactNode, useState } from "react";
import { Modal, ScrollView, TextInput, type TextInputProps, View } from "react-native";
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
export function Dialog({ title, isOpen, isBusy = false, onClose, children }: { title: string; isOpen: boolean; isBusy?: boolean; onClose: () => void; children: ReactNode }) {
  const colours = useColours();
  const close = () => { if (!isBusy) onClose(); };
  return (
    <Modal visible={isOpen} transparent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: "center", padding: EDGE, backgroundColor: "#17161f99" }}>
        <View accessibilityViewIsModal style={{ maxHeight: "90%", borderRadius: radius.groupRow, backgroundColor: colours.surface }}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
            <Text kind="heading">{title}</Text>
            {children}
            <Button kind="ordinary" label="Cancel" isDisabled={isBusy} onPress={close} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Asks before something that ends or removes, and says what will happen. */
export function ConfirmButton<T>({ label, spoken, title, explanation, confirm, confirming, kind = "danger", messages, perform, onDone }: {
  label: string; spoken?: string; title: string; explanation: string; confirm: string; confirming: string; kind?: "danger" | "ordinary"; messages?: Record<string, string>;
  perform: (key: string) => Promise<T>; onDone: () => void;
}) {
  const [isOpen, setOpen] = useState(false);
  const action = useAction((_: null, key) => perform(key));
  return (
    <>
      <Button kind={kind} label={label} spoken={spoken} onPress={() => setOpen(true)} />
      <Dialog title={title} isOpen={isOpen} isBusy={action.isPending} onClose={() => setOpen(false)}>
        <Text>{explanation}</Text>
        {isOpen && <ErrorNote error={action.error} messages={messages} />}
        <Button kind={kind === "danger" ? "danger" : "main"} label={confirm} busyLabel={confirming} isBusy={action.isPending} onPress={() => void action.run(null, () => { setOpen(false); onDone(); })} />
      </Dialog>
    </>
  );
}
