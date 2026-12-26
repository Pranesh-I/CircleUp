import { useState } from "react";
import { Modal, ScrollView, TextInput, type TextInputProps, View } from "react-native";
import { useAction } from "./use-action";
import { Button, ErrorNote, Text } from "./parts";
import { EDGE, font, useColours } from "./theme";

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
          minHeight: 48, borderRadius: 8, borderWidth: error || isFocused ? 2 : 1, borderColor: error ? colours.danger : isFocused ? colours.accent : colours.field,
          paddingHorizontal: 12, paddingVertical: 10, fontFamily: font, fontSize: 17, color: colours.ink, backgroundColor: colours.page, textAlignVertical: input.multiline ? "top" : "center",
        }}
      />
      {error && <Text tone="danger" accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
}

/** Asks before something that ends or removes, and says what will happen. */
export function ConfirmButton<T>({ label, title, explanation, confirm, confirming, kind = "danger", messages, perform, onDone }: {
  label: string; title: string; explanation: string; confirm: string; confirming: string; kind?: "danger" | "ordinary"; messages?: Record<string, string>;
  perform: (key: string) => Promise<T>; onDone: () => void;
}) {
  const colours = useColours();
  const [isOpen, setOpen] = useState(false);
  const action = useAction((_: null, key) => perform(key));
  const close = () => { if (!action.isPending) setOpen(false); };
  return (
    <>
      <Button kind={kind} label={label} onPress={() => setOpen(true)} />
      <Modal visible={isOpen} transparent animationType="fade" onRequestClose={close}>
        <View style={{ flex: 1, justifyContent: "center", padding: EDGE, backgroundColor: "#000000aa" }}>
          <View accessibilityViewIsModal style={{ maxHeight: "90%", borderRadius: 8, backgroundColor: colours.page }}>
            <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
              <Text kind="heading">{title}</Text>
              <Text>{explanation}</Text>
              {isOpen && <ErrorNote error={action.error} messages={messages} />}
              <Button kind={kind === "danger" ? "danger" : "main"} label={confirm} busyLabel={confirming} isBusy={action.isPending} onPress={() => void action.run(null, () => { setOpen(false); onDone(); })} />
              <Button kind="ordinary" label="Cancel" isDisabled={action.isPending} onPress={close} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
