import { Image } from "expo-image";
import { useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, View } from "react-native";
import { api } from "@/auth";
import { Bubble, MessageRow } from "@/chat/bubble";
import { type Message, quoteOf, rowsOf } from "@/chat/chat";
import { Composer, type Draft } from "@/chat/composer";
import { ChatHeader } from "@/chat/header";
import { ChatPattern } from "@/chat/pattern";
import { QuoteLine } from "@/chat/quote";
import { matches } from "@/chat/search";
import { UnusablePhoto } from "@/chat/send-photo";
import { isAnswerGone, useChat } from "@/chat/use-chat";
import { useSeen } from "@/chat/use-seen";
import { BlockDialog } from "@/groups/block";
import { GroupBar, GroupHeader, GroupStatus, useGroupFrame } from "@/groups/frame";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError, describeError } from "@/lib/api/errors";
import { localDay } from "@/lib/format";
import { storageOrigin } from "@/photos/config";
import { loadLimits } from "@/photos/load";
import { limitsOf, MESSAGES } from "@/photos/rules";
import { ConfirmDialog } from "@/ui/forms";
import { Icon } from "@/ui/icons";
import { Pop } from "@/ui/motion";
import { Button, ErrorNote, Loading, Note, Text } from "@/ui/parts";
import { EDGE, radius, useColours } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { useData } from "@/ui/use-data";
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
  // Media applies the rules itself. Without an answer, the general ones do.
  const { data: photoRules } = useData(`${groupId} photo limits`, () => loadLimits(api, groupId));
  const chat = useChat(groupId, me, group?.status, photoRules?.limits ?? limitsOf(undefined));
  const [draft, setDraft] = useState<Draft>();
  const [chosen, setChosen] = useState<Message>();
  const [toBlock, setToBlock] = useState<Message>();
  const [opened] = useState(() => Date.now());
  const [wanted, setWanted] = useState<string>();
  const [at, setAt] = useState(0);
  const [isFar, setFar] = useState(false);
  const list = useRef<FlatList>(null);
  const today = localDay(new Date().toISOString());
  const messages = chat.messages.filter(({ isHidden }) => !isHidden);
  // Whoever writes about a message that is gone now starts again.
  const target = draft && messages.find(({ id }) => id === draft.message.id);
  const about = target && !target.isDeleted ? draft : undefined;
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
              ref={list} inverted data={rows} extraData={`${words} ${current} ${canWrite}`} keyExtractor={({ message }) => message.id} style={styles.grow} contentContainerStyle={styles.list}
              keyboardShouldPersistTaps="handled" onEndReached={() => void chat.loadOlder()} onEndReachedThreshold={0.5} maintainVisibleContentPosition={{ minIndexForVisible: 1, autoscrollToTopThreshold: 120 }}
              onScroll={({ nativeEvent }) => setFar(nativeEvent.contentOffset.y > FAR_AWAY)} scrollEventThrottle={100}
              // Not drawn yet: go near it first, then to it.
              onScrollToIndexFailed={({ index, averageItemLength }) => { list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false }); setTimeout(() => goTo(index), 120); }}
              renderItem={({ item, index }) => (
                <MessageRow
                  row={item} groupId={groupId} me={me} canWrite={canWrite} quote={quoteOf(item.message, chat.messages)} isNew={Date.parse(item.message.time ?? "") > opened} today={today} wanted={words} isCurrent={index === current}
                  onDelete={() => setChosen(item.message)} onBlock={() => setToBlock(item.message)}
                  onReact={(kind) => chat.react(item.message.id, kind)} onDraft={(kind) => setDraft({ kind, message: item.message, name: item.message.accountId === me ? "yourself" : item.message.name })}
                  onShowQuoted={rows.some(({ message }) => message.id === item.message.quote?.id) ? () => goTo(rows.findIndex(({ message }) => message.id === item.message.quote!.id)) : undefined}
                />
              )}
              // The list stands on its head, so its header is below the newest message.
              ListHeaderComponent={chat.outgoing.length ? (
                <View style={styles.outgoing}>
                  {chat.outgoing.map(({ key, text, answers, photo, error: failure }) => (
                    <View key={key} style={styles.waiting}>
                      <Bubble isMine hasTail>
                        {answers && <QuoteLine quote={quoteOf({ ...answers, quote: { ...answers } }, chat.messages)!} me={me} />}
                        {photo && <Image source={{ uri: photo.uri }} cachePolicy="none" contentFit="cover" accessible accessibilityLabel="Your photo" style={styles.photo} />}
                        {text !== "" && <Text>{text}</Text>}
                        {!failure && <Text kind="extra" accessibilityLiveRegion="polite" style={styles.sending}>{photo && !photo.id && key === chat.outgoing.find((one) => !one.error)?.key ? `Uploading ${Math.floor(chat.progress * 100)}%` : "Sending…"}</Text>}
                      </Bubble>
                      {failure ? (
                        <View style={[styles.failed, { backgroundColor: colours.dangerTint }]}>
                          <Text kind="extra" tone="danger" accessibilityLiveRegion="polite">Not sent. {explain({ answers, photo, error: failure })}</Text>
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
          <ErrorNote error={chat.refusal} messages={{ NOT_FOUND: "This message was deleted." }} />
          {chat.ended === undefined && chat.isUnreachable && <Note tone="warn">New messages cannot be loaded at the moment. CircleUp keeps trying.</Note>}
        </View>
        {canWrite && (
          <Composer
            groupId={groupId} groupName={group.name} canAddPhotos={storageOrigin !== ""} draft={about} onEnd={() => setDraft(undefined)} onEdit={({ id }, text) => chat.edit(id, text)}
            onSend={(text, photos) => { chat.send(text, about?.message, photos); setDraft(undefined); toNewest(); }}
          />
        )}
      </View>
      {chosen && (
        <ConfirmDialog
          isOpen onClose={() => setChosen(undefined)} title="Delete this message?" confirm="Delete" confirming="Deleting"
          explanation={`It disappears for everybody in the group. Somebody may have read it already.${chosen.photoId ? " The photo stays in the album." : ""} This cannot be undone.`}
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

function explain(one: Parameters<typeof isAnswerGone>[0]): string {
  const { photo, error } = one;
  if (isAnswerGone(one)) return "The message that you answer was deleted. Sent again, yours goes without it.";
  if (error instanceof UnusablePhoto) return error.message;
  return (photo && !photo.id && error instanceof ApiError && MESSAGES[error.reason]) || describeError(error);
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
  photo: { width: 232, maxWidth: "100%", aspectRatio: 4 / 3, borderRadius: 11, marginBottom: 4 },
});
