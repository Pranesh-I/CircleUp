import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { choosePhotos, takePhoto } from "@/photos/files";
import { Icon } from "@/ui/icons";
import { useFollow, usePressed } from "@/ui/motion";
import { ErrorNote, Note, Text } from "@/ui/parts";
import { type PopItem, PopMenu } from "@/ui/pop-menu";
import { font, useColours } from "@/ui/theme";
import { type Message, MESSAGE_LENGTH } from "./chat";

/** More at once would hide the conversation. */
const MOST_PHOTOS = 10;

/** What the next message is about, if it is about one. */
export interface Draft { kind: "answer" | "edit"; message: Message; /** Of whoever wrote it. */ name: string }

export function Composer({ groupId, groupName, canAddPhotos, draft, onEnd, onSend, onEdit }: {
  groupId: string; groupName: string; canAddPhotos: boolean; draft?: Draft; onEnd: () => void; onSend: (text: string, photos: string[]) => void; onEdit: (message: Message, text: string) => Promise<void>;
}) {
  const colours = useColours();
  const router = useRouter();
  const [text, setText] = useState("");
  /** Apart from the text above, which is still there after the change. */
  const [change, setChange] = useState<{ id: string; text: string; isSaving?: boolean; error?: unknown }>();
  const [photos, setPhotos] = useState<string[]>([]);
  const [problem, setProblem] = useState<string>();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const edited = draft?.kind === "edit" ? draft.message : undefined;
  const own = edited && change?.id === edited.id ? change : undefined;
  const words = edited ? own?.text ?? edited.text : text;
  const isEmpty = !words.trim() && !(edited ? edited.photoId : photos.length);
  const isOff = isEmpty || own?.isSaving === true;
  const ready = useFollow(!isOff, 200);
  const pressed = usePressed(0.88);
  const params = { groupId };
  const about = draft && `${draft.kind} ${draft.message.id}`;
  useEffect(() => {
    if (!about) return;
    // The menu has to be gone first, otherwise the keyboard does not open.
    const timer = setTimeout(() => field.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [about]);

  async function pick(from: () => Promise<string[] | undefined>) {
    setProblem(undefined);
    try {
      const uris = await from();
      if (!uris) return setProblem("CircleUp may not use the camera. Allow it in the phone’s settings.");
      if (photos.length + uris.length > MOST_PHOTOS) setProblem(`At most ${MOST_PHOTOS} photos can be sent at once.`);
      setPhotos((all) => [...all, ...uris].slice(0, MOST_PHOTOS));
    } catch {
      setProblem("The phone could not open its photos or camera. Try again.");
    }
  }

  async function send() {
    if (!edited) {
      onSend(text.trim(), photos);
      setText("");
      setPhotos([]);
      setProblem(undefined);
      return;
    }
    setChange({ id: edited.id, text: words, isSaving: true });
    try {
      if (words.trim() !== edited.text) await onEdit(edited, words.trim());
      setChange(undefined);
      onEnd();
    } catch (error) {
      setChange({ id: edited.id, text: words, error });
    }
  }

  const items: PopItem[] = [
    ...(canAddPhotos ? [
      { label: "Photo", icon: "photos" as const, onSelect: () => void pick(choosePhotos) },
      { label: "Camera", icon: "camera" as const, onSelect: () => void pick(takePhoto) },
    ] : []),
    { label: "Expense", icon: "expenses", onSelect: () => router.replace({ pathname: "/groups/[groupId]/expenses/new", params }) },
    { label: "Event", icon: "events", onSelect: () => router.replace({ pathname: "/groups/[groupId]/events/new", params }) },
    { label: "Poll", icon: "poll", onSelect: () => router.push({ pathname: "/groups/[groupId]/events/polls/new", params }) },
    { label: "Pin on the map", icon: "map", onSelect: () => router.push({ pathname: "/groups/[groupId]/map/pin", params }) },
  ];
  return (
    <View style={[styles.foot, { borderColor: colours.line }]}>
      <ErrorNote error={own?.error} messages={{ FAILED_PRECONDITION: "A message can be edited for 15 minutes. This one is older now.", NOT_FOUND: "This message was deleted." }} />
      {problem !== undefined && <Note tone="warn">{problem}</Note>}
      {draft && (
        <View style={[styles.draft, { borderColor: colours.accent, backgroundColor: colours.page }]}>
          <Icon name={edited ? "edit" : "reply"} size={20} color={colours.accent} />
          <View style={{ flex: 1 }}>
            <Text kind="label" numberOfLines={1}>{edited ? "Edit your message" : `Reply to ${draft.name}`}</Text>
            <Text kind="extra" numberOfLines={1}>{draft.message.text || "Photo"}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={edited ? "Stop editing" : "Do not reply"} onPress={onEnd} style={styles.round}><Icon name="close" size={20} color={colours.ink} /></Pressable>
        </View>
      )}
      {!edited && photos.length > 0 && (
        <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chosen}>
          {photos.map((uri, i) => (
            <View key={uri}>
              <Image source={{ uri }} cachePolicy="none" contentFit="cover" accessible accessibilityLabel={`Photo ${i + 1}`} style={styles.small} />
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={8} onPress={() => setPhotos(photos.filter((one) => one !== uri))} style={[styles.remove, { backgroundColor: colours.surface, borderColor: colours.line }]}><Icon name="close" size={16} color={colours.ink} /></Pressable>
            </View>
          ))}
        </ScrollView>
      )}
      <View style={styles.composer}>
        {!edited && <PopMenu label="Add something" style={styles.round} items={items}><Icon name="add" color={colours.ink} /></PopMenu>}
        <TextInput
          ref={field} accessibilityLabel={edited ? "Edit your message" : `Message ${groupName}`} placeholder={edited ? "Edit your message" : photos.length ? "Add a caption" : "Message"} placeholderTextColor={colours.muted} multiline maxLength={MESSAGE_LENGTH}
          editable={!own?.isSaving} value={words} onChangeText={(next) => (edited ? setChange({ id: edited.id, text: next }) : setText(next))} selectionColor={colours.accent} style={[styles.input, { color: colours.ink, backgroundColor: colours.page }]}
        />
        <Animated.View style={pressed.style}>
          <Pressable
            accessibilityRole="button" accessibilityLabel={edited ? "Save" : "Send"} accessibilityState={{ disabled: isOff }} disabled={isOff} onPress={() => void send()} {...pressed.handlers}
            style={[styles.round, { backgroundColor: colours.tint }]}
          >
            <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 23, backgroundColor: colours.fill, opacity: ready, transform: [{ scale: ready }] }]} />
            <Icon name={edited ? "check" : "send"} color={isOff ? colours.muted : colours.onFill} />
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  foot: { gap: 8, padding: 8, borderTopWidth: 1 },
  round: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  draft: { flexDirection: "row", alignItems: "center", gap: 10, borderLeftWidth: 4, borderRadius: 10, paddingLeft: 12 },
  chosen: { gap: 12, paddingTop: 8, paddingRight: 10 },
  small: { width: 76, height: 76, borderRadius: 12 },
  remove: { position: "absolute", top: -8, right: -8, width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  input: { flex: 1, minHeight: 46, maxHeight: 130, borderRadius: 23, paddingHorizontal: 18, paddingVertical: 11, fontFamily: font, fontSize: 16 },
});
