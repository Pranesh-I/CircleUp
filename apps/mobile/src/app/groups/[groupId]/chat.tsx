import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from "react-native";
import { api } from "@/auth";
import { type ChatRow, type Message, MESSAGE_LENGTH, rowsOf } from "@/chat/chat";
import { useChat } from "@/chat/use-chat";
import { GroupBar, GroupHeader, GroupStatus, useGroupFrame } from "@/groups/frame";
import { unwrap, withKey } from "@/lib/api/client";
import { describeError } from "@/lib/api/errors";
import { localDay } from "@/lib/format";
import { formatClock } from "@/location/places";
import { Dialog } from "@/ui/forms";
import { Icon } from "@/ui/icons";
import { Button, ErrorNote, Face, Loading, Note, Text } from "@/ui/parts";
import { EDGE, font, useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import { useIsTyping } from "@/ui/use-is-typing";

/** The conversation of a group. Only the messages scroll. */
export default function Chat() {
  const { groupId } = useGroupFrame()!;
  return <Conversation key={groupId} />;
}

function Conversation() {
  const { groupId, group, me, error } = useGroupFrame()!;
  const colours = useColours();
  const isTyping = useIsTyping();
  const chat = useChat(groupId, me, group?.status);
  const [chosen, setChosen] = useState<Message>();
  const remove = useAction((id: string, key) => unwrap(api.DELETE("/v1/groups/{groupId}/messages/{messageId}", { params: { path: { groupId, messageId: id }, header: withKey(key) } })));
  const today = localDay(new Date().toISOString());
  const isReady = chat.isLoaded && me !== undefined;
  const canWrite = isReady && group?.status === "GROUP_STATUS_ACTIVE" && chat.ended === undefined;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colours.page }}>
      {isTyping ? <GroupBar /> : <GroupHeader current="chat" />}
      {isReady ? (
        <FlatList
          inverted data={rowsOf(chat.messages, ({ time }) => localDay(time))} keyExtractor={({ message }) => message.id} style={styles.grow} contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled" onEndReached={() => void chat.loadOlder()} onEndReachedThreshold={0.5} maintainVisibleContentPosition={{ minIndexForVisible: 1, autoscrollToTopThreshold: 120 }}
          renderItem={({ item }) => <MessageRow row={item} isMine={item.message.accountId === me} today={today} onDelete={() => setChosen(item.message)} />}
          // The list stands on its head, so its header is below the newest message.
          ListHeaderComponent={chat.outgoing.length ? (
            <View style={styles.outgoing}>
              {chat.outgoing.map(({ key, text, error: failure }) => (
                <View key={key} style={styles.waiting}>
                  <View style={[styles.bubble, styles.mine, { backgroundColor: colours.fill, borderColor: colours.fill, opacity: 0.75 }]}><Text style={{ color: colours.onFill }}>{text}</Text></View>
                  {failure ? (
                    <>
                      <Text kind="extra" tone="danger" accessibilityLiveRegion="polite" style={styles.right}>Not sent. {describeError(failure)}</Text>
                      <View style={styles.buttons}>
                        <Button kind="ordinary" label="Remove" onPress={() => chat.discard(key)} />
                        <Button kind="ordinary" label="Send again" onPress={() => chat.sendAgain(key)} />
                      </View>
                    </>
                  ) : <Text kind="extra">Sending…</Text>}
                </View>
              ))}
            </View>
          ) : undefined}
          ListFooterComponent={chat.isLoadingOlder ? <Loading label="Loading older messages" /> : undefined}
        />
      ) : <View style={[styles.grow, { padding: EDGE }]}>{chat.ended === undefined && <Loading />}</View>}
      {isReady && chat.messages.length + chat.outgoing.length === 0 && <Text kind="extra" style={styles.empty}>No messages yet.{canWrite && " Write the first one."}</Text>}
      <View style={styles.notes}>
        <GroupStatus />
        {!me && <ErrorNote error={error} />}
        {/* The state of the group is explained above. */}
        {(group?.status === "GROUP_STATUS_ACTIVE" || !group) && <ErrorNote error={chat.ended} />}
        {chat.ended === undefined && chat.isUnreachable && <Note tone="warn">New messages cannot be loaded at the moment. CircleUp keeps trying.</Note>}
      </View>
      {canWrite && <Composer groupName={group.name} onSend={chat.send} />}
      <Dialog title="Delete this message?" isOpen={chosen !== undefined} isBusy={remove.isPending} onClose={() => setChosen(undefined)}>
        <Text>It disappears for everybody in the group. Somebody may have read it already. This cannot be undone.</Text>
        <ErrorNote error={remove.error} />
        <Button kind="danger" label="Delete" busyLabel="Deleting" isBusy={remove.isPending} onPress={() => { if (chosen) void remove.run(chosen.id, () => { chat.forget(chosen.id); setChosen(undefined); }); }} />
      </Dialog>
    </KeyboardAvoidingView>
  );
}

function MessageRow({ row: { message, day, isFirst, isLast }, isMine, today, onDelete }: { row: ChatRow; isMine: boolean; today: string; onDelete: () => void }) {
  const colours = useColours();
  const { accountId, name, text, time, isDeleted } = message;
  const words = isDeleted ? "This message was deleted" : text;
  const clock = formatClock(time);
  return (
    <View style={{ paddingTop: isFirst ? 14 : 6 }}>
      {day !== undefined && <Text kind="extra" style={styles.day}>{day === today ? "Today" : day}</Text>}
      <View style={[styles.row, isMine && styles.end]}>
        {!isMine && <View style={styles.face}>{isLast && <Face accountId={accountId} name={name} size={32} />}</View>}
        <View style={[styles.side, isMine && styles.end]}>
          {isFirst && !isMine && <Text kind="label" numberOfLines={1} importantForAccessibility="no" style={styles.name}>{name}</Text>}
          <View
            accessible accessibilityLabel={`${isMine ? "You" : name}: ${words}, ${clock}`}
            style={[styles.bubble, isMine ? styles.mine : styles.theirs, isDeleted ? { borderColor: colours.field, borderStyle: "dashed" } : isMine ? { backgroundColor: colours.fill, borderColor: colours.fill } : { backgroundColor: colours.surface, borderColor: colours.line }]}
          >
            <Text style={isDeleted ? { color: colours.muted } : isMine && { color: colours.onFill }}>{words}</Text>
          </View>
          <View style={styles.line}>
            <Text kind="extra" importantForAccessibility="no" style={styles.small}>{clock}</Text>
            {isMine && !isDeleted && (
              <Pressable accessibilityRole="button" accessibilityLabel={`Delete your message: ${text.slice(0, 60)}`} hitSlop={{ top: 6, bottom: 10, left: 8, right: 12 }} onPress={onDelete} style={styles.delete}>
                <Text kind="extra" style={[styles.small, { textDecorationLine: "underline" }]}>Delete</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

function Composer({ groupName, onSend }: { groupName: string; onSend: (text: string) => void }) {
  const colours = useColours();
  const [text, setText] = useState("");
  const isEmpty = !text.trim();
  return (
    <View style={styles.composer}>
      <TextInput
        accessibilityLabel={`Message ${groupName}`} placeholder={`Message ${groupName}`} placeholderTextColor={colours.muted} multiline maxLength={MESSAGE_LENGTH} value={text} onChangeText={setText} selectionColor={colours.accent}
        style={[styles.input, { color: colours.ink, borderColor: colours.field, backgroundColor: colours.surface }]}
      />
      <Pressable
        accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: isEmpty }} disabled={isEmpty} onPress={() => { onSend(text.trim()); setText(""); }}
        style={({ pressed }) => [styles.send, { borderColor: colours.field, backgroundColor: isEmpty ? colours.surface : colours.fill }, pressed && { opacity: 0.8 }]}
      >
        <Icon name="send" color={isEmpty ? colours.muted : colours.onFill} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  list: { paddingHorizontal: EDGE, paddingVertical: 10 },
  empty: { textAlign: "center", padding: EDGE },
  notes: { paddingHorizontal: EDGE, gap: 8 },
  day: { alignSelf: "center", paddingBottom: 10, fontWeight: "600" },
  row: { flexDirection: "row", gap: 10 },
  end: { alignItems: "flex-end", justifyContent: "flex-end" },
  face: { width: 36, justifyContent: "flex-end", paddingBottom: 18 },
  side: { flexShrink: 1, maxWidth: "82%", alignItems: "flex-start" },
  name: { marginBottom: 3 },
  bubble: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  mine: { borderBottomRightRadius: 5 },
  theirs: { borderBottomLeftRadius: 5 },
  line: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 },
  small: { fontSize: 13, lineHeight: 18 },
  delete: { minWidth: 44, alignItems: "flex-end" },
  outgoing: { paddingTop: 10, gap: 10 },
  waiting: { alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "82%", gap: 4 },
  right: { textAlign: "right" },
  buttons: { flexDirection: "row", gap: 8 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 10, paddingHorizontal: EDGE, paddingVertical: 12 },
  input: { flex: 1, minHeight: 48, maxHeight: 130, borderWidth: 1, borderRadius: 24, paddingHorizontal: 18, paddingVertical: 12, fontFamily: font, fontSize: 16 },
  send: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
