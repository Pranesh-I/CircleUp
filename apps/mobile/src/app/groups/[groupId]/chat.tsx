import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Animated, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from "react-native";
import { api } from "@/auth";
import { Bubble, MessageRow } from "@/chat/bubble";
import { type Message, MESSAGE_LENGTH, rowsOf } from "@/chat/chat";
import { ChatHeader } from "@/chat/header";
import { ChatPattern } from "@/chat/pattern";
import { matches } from "@/chat/search";
import { useChat } from "@/chat/use-chat";
import { useSeen } from "@/chat/use-seen";
import { BlockDialog } from "@/groups/block";
import { GroupBar, GroupHeader, GroupStatus, useGroupFrame } from "@/groups/frame";
import { unwrap, withKey } from "@/lib/api/client";
import { describeError } from "@/lib/api/errors";
import { localDay } from "@/lib/format";
import { ConfirmDialog } from "@/ui/forms";
import { Icon } from "@/ui/icons";
import { Pop, useFollow, usePressed } from "@/ui/motion";
import { Button, ErrorNote, Loading, Note, Text } from "@/ui/parts";
import { PopMenu } from "@/ui/pop-menu";
import { EDGE, font, radius, useColours } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { useIsTyping } from "@/ui/use-is-typing";

/** The conversation of a group, in a frame of its own. Only the messages scroll. */
export default function Chat() {
  const { groupId } = useGroupFrame()!;
  return <Conversation key={groupId} />;
}

const FAR_AWAY = 320;

function Conversation() {
  const { groupId, group, me, error } = useGroupFrame()!;
  const colours = useColours();
  const isTyping = useIsTyping();
  const chat = useChat(groupId, me, group?.status);
  const [chosen, setChosen] = useState<Message>();
  const [toBlock, setToBlock] = useState<Message>();
  const [opened] = useState(() => Date.now());
  const [wanted, setWanted] = useState<string>();
  const [at, setAt] = useState(0);
  const [isFar, setFar] = useState(false);
  const list = useRef<FlatList>(null);
  const today = localDay(new Date().toISOString());
  const messages = chat.messages.filter(({ isHidden }) => !isHidden);
  const isReady = chat.isLoaded && me !== undefined;
  const isActive = group?.status === "GROUP_STATUS_ACTIVE";
  const canWrite = isReady && isActive && chat.ended === undefined;
  const isEmpty = isReady && messages.length + chat.outgoing.length === 0;
  // Also what is hidden: it does not count as new.
  useSeen(groupId, chat.messages.at(-1)?.sequence ?? 0, !isFar);

  const rows = rowsOf(messages, ({ time }) => localDay(time));
  const words = wanted?.trim() ?? "";
  const found = words ? rows.flatMap(({ message }, i) => (!message.isDeleted && matches(message.text, words) ? [i] : [])) : [];
  const place = Math.min(at, found.length - 1);
  const current = found[place];
  const goTo = (index: number | undefined) => { if (index !== undefined) list.current?.scrollToIndex({ index, viewPosition: 0.5 }); };
  const step = (by: 1 | -1) => { const next = Math.min(Math.max(place + by, 0), found.length - 1); setAt(next); goTo(found[next]); };
  const toNewest = () => list.current?.scrollToOffset({ offset: 0 });
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colours.page }}>
      {isTyping ? <GroupBar /> : <GroupHeader current="chat" />}
      <View style={[styles.frame, { backgroundColor: colours.surface, borderColor: colours.line }, isTyping && styles.wide]}>
        <ChatHeader wanted={wanted} onSearch={(text) => { setWanted(text); setAt(0); }} result={!words ? "" : found.length ? `${place + 1} of ${found.length}` : "None"} onStep={found.length > 0 ? step : undefined} />
        <View style={styles.grow}>
          <ChatPattern />
          {isReady ? (
            <FlatList
              ref={list} inverted data={rows} extraData={`${words} ${current}`} keyExtractor={({ message }) => message.id} style={styles.grow} contentContainerStyle={styles.list}
              keyboardShouldPersistTaps="handled" onEndReached={() => void chat.loadOlder()} onEndReachedThreshold={0.5} maintainVisibleContentPosition={{ minIndexForVisible: 1, autoscrollToTopThreshold: 120 }}
              onScroll={({ nativeEvent }) => setFar(nativeEvent.contentOffset.y > FAR_AWAY)} scrollEventThrottle={100}
              // Not drawn yet: go near it first, then to it.
              onScrollToIndexFailed={({ index, averageItemLength }) => { list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false }); setTimeout(() => goTo(index), 120); }}
              renderItem={({ item, index }) => (
                <MessageRow
                  row={item} isMine={item.message.accountId === me} isNew={Date.parse(item.message.time ?? "") > opened} today={today} wanted={words} isCurrent={index === current}
                  onDelete={() => setChosen(item.message)} onBlock={() => setToBlock(item.message)}
                />
              )}
              // The list stands on its head, so its header is below the newest message.
              ListHeaderComponent={chat.outgoing.length ? (
                <View style={styles.outgoing}>
                  {chat.outgoing.map(({ key, text, error: failure }) => (
                    <View key={key} style={styles.waiting}>
                      <Bubble isMine hasTail><Text>{text}</Text>{!failure && <Text kind="extra" style={styles.sending}>Sending…</Text>}</Bubble>
                      {failure ? (
                        <View style={[styles.failed, { backgroundColor: colours.dangerTint }]}>
                          <Text kind="extra" tone="danger" accessibilityLiveRegion="polite">Not sent. {describeError(failure)}</Text>
                          <View style={styles.buttons}>
                            <Button kind="ordinary" label="Remove" onPress={() => chat.discard(key)} />
                            <Button kind="ordinary" label="Send again" onPress={() => chat.sendAgain(key)} />
                          </View>
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : undefined}
              ListFooterComponent={chat.isLoadingOlder ? <View style={styles.older}><Loading label="Loading older messages" /></View> : undefined}
            />
          ) : <View style={[styles.grow, { padding: EDGE }]}>{chat.ended === undefined && <Loading />}</View>}
          {isEmpty && (
            <View pointerEvents="none" style={styles.middle}>
              <Pop style={[styles.empty, { backgroundColor: colours.surface }]}>
                <View style={[styles.emptyIcon, { backgroundColor: colours.fill }]}><Icon name="chat" size={26} color={colours.onFill} /></View>
                <Text kind="label">No messages yet</Text>
                {canWrite && <Text kind="extra">Write the first one.</Text>}
              </Pop>
            </View>
          )}
          {isFar && (
            <Pop style={styles.newest}>
              <Pressable accessibilityRole="button" accessibilityLabel="Go to the newest message" onPress={toNewest} style={[styles.round, { borderWidth: 1, borderColor: colours.line, backgroundColor: colours.surface }]}>
                <Icon name="down" color={colours.accent} />
              </Pressable>
            </Pop>
          )}
        </View>
        <View style={styles.notes}>
          <GroupStatus />
          {!me && <ErrorNote error={error} />}
          {/* The state of the group is explained above. */}
          {(isActive || !group) && <ErrorNote error={chat.ended} />}
          {chat.ended === undefined && chat.isUnreachable && <Note tone="warn">New messages cannot be loaded at the moment. CircleUp keeps trying.</Note>}
        </View>
        {canWrite && <Composer groupId={groupId} groupName={group.name} onSend={(text) => { chat.send(text); toNewest(); }} />}
      </View>
      {chosen && (
        <ConfirmDialog
          isOpen onClose={() => setChosen(undefined)} title="Delete this message?" confirm="Delete" confirming="Deleting"
          explanation="It disappears for everybody in the group. Somebody may have read it already. This cannot be undone."
          perform={(key) => unwrap(api.DELETE("/v1/groups/{groupId}/messages/{messageId}", { params: { path: { groupId, messageId: chosen.id }, header: withKey(key) } }))} onDone={() => chat.forget(chosen.id)}
        />
      )}
      {toBlock && (
        <BlockDialog
          isOpen name={toBlock.name} target={{ blockedAccountId: toBlock.accountId }} onClose={() => setToBlock(undefined)}
          onDone={() => { chat.hide(toBlock.accountId); toast(`${toBlock.name} is blocked.`); }}
        />
      )}
    </KeyboardAvoidingView>
  );
}

function Composer({ groupId, groupName, onSend }: { groupId: string; groupName: string; onSend: (text: string) => void }) {
  const colours = useColours();
  const router = useRouter();
  const [text, setText] = useState("");
  const isEmpty = !text.trim();
  const ready = useFollow(!isEmpty, 200);
  const pressed = usePressed(0.88);
  const params = { groupId };
  return (
    <View style={[styles.composer, { borderColor: colours.line }]}>
      <PopMenu
        label="Add something" style={styles.round}
        items={[
          { label: "Photo", icon: "photos", onSelect: () => router.push({ pathname: "/groups/[groupId]/photos/add", params }) },
          { label: "Expense", icon: "expenses", onSelect: () => router.replace({ pathname: "/groups/[groupId]/expenses/new", params }) },
          { label: "Event", icon: "events", onSelect: () => router.replace({ pathname: "/groups/[groupId]/events/new", params }) },
          { label: "Poll", icon: "poll", onSelect: () => router.push({ pathname: "/groups/[groupId]/events/polls/new", params }) },
          { label: "Pin on the map", icon: "map", onSelect: () => router.push({ pathname: "/groups/[groupId]/map/pin", params }) },
        ]}
      >
        <Icon name="add" color={colours.ink} />
      </PopMenu>
      <TextInput
        accessibilityLabel={`Message ${groupName}`} placeholder="Message" placeholderTextColor={colours.muted} multiline maxLength={MESSAGE_LENGTH} value={text} onChangeText={setText} selectionColor={colours.accent}
        style={[styles.input, { color: colours.ink, backgroundColor: colours.page }]}
      />
      <Animated.View style={pressed.style}>
        <Pressable
          accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: isEmpty }} disabled={isEmpty} onPress={() => { onSend(text.trim()); setText(""); }} {...pressed.handlers}
          style={[styles.round, { backgroundColor: colours.tint }]}
        >
          <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 23, backgroundColor: colours.fill, opacity: ready, transform: [{ scale: ready }] }]} />
          <Icon name="send" color={isEmpty ? colours.muted : colours.onFill} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  frame: { flex: 1, marginHorizontal: 10, marginBottom: 10, borderWidth: 1, borderRadius: 22, overflow: "hidden" },
  /** The keyboard leaves little room. */
  wide: { marginHorizontal: 0, marginBottom: 0, borderWidth: 0, borderRadius: 0 },
  round: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  list: { paddingVertical: 10 },
  older: { alignSelf: "center" },
  middle: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  empty: { borderRadius: radius.groupRow, paddingHorizontal: 26, paddingVertical: 18, alignItems: "center", gap: 6 },
  emptyIcon: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  newest: { position: "absolute", right: 12, bottom: 12 },
  notes: { paddingHorizontal: 10, gap: 8 },
  outgoing: { paddingTop: 3, paddingHorizontal: 12, gap: 6 },
  waiting: { alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "80%", gap: 6 },
  sending: { fontSize: 12, lineHeight: 16, textAlign: "right" },
  failed: { borderRadius: radius.control, padding: 10, gap: 8 },
  buttons: { flexDirection: "row", gap: 8 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 6, padding: 8, borderTopWidth: 1 },
  input: { flex: 1, minHeight: 46, maxHeight: 130, borderRadius: 23, paddingHorizontal: 18, paddingVertical: 11, fontFamily: font, fontSize: 16 },
});
