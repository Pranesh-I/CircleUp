import { useRouter } from "expo-router";
import { Pressable, Share, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { formatClock } from "@/location/places";
import { Icon } from "@/ui/icons";
import { Rise } from "@/ui/motion";
import { Face, Text } from "@/ui/parts";
import { type PopItem, PopMenu } from "@/ui/pop-menu";
import { SwipeRow } from "@/ui/swipe-row";
import { useColours, useIsDark } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { canEdit, type ChatRow, emojiOf, type Quote, REACTIONS, type ReactionKind, reactionOf, whoReacted } from "./chat";
import { ChatPhoto } from "./photo";
import { QuoteLine } from "./quote";
import { piecesOf } from "./search";

/** The shape around the words. The last one of a run has a tail. */
export function Bubble({ isMine, hasTail, isDeleted = false, isCurrent = false, children }: { isMine: boolean; hasTail: boolean; isDeleted?: boolean; isCurrent?: boolean; children: React.ReactNode }) {
  const colours = useColours();
  const isDark = useIsDark();
  const fill = isMine ? colours.tint : isDark ? "#2c2a3a" : colours.surface;
  return (
    <View style={[styles.bubble, { backgroundColor: fill, borderColor: isCurrent ? colours.accent : fill }, hasTail && (isMine ? { borderBottomRightRadius: 0 } : { borderBottomLeftRadius: 0 }), isDeleted && { opacity: 0.75 }]}>
      {children}
      {hasTail && <Svg width={8} height={12} viewBox="0 0 8 12" style={[styles.tail, isMine ? { right: -8, transform: [{ scaleX: -1 }] } : { left: -8 }]}><Path d="M8 0V12H0.500C4.500 10 7 6 8 0Z" fill={fill} /></Svg>}
    </View>
  );
}

/** One message with its day, its author and its menu. */
export function MessageRow({ row: { message, day, isFirst, isLast }, groupId, quote, me, canWrite, isNew, today, wanted, isCurrent, onDelete, onBlock, onReact, onDraft, onShowQuoted }: {
  row: ChatRow; groupId: string; quote?: Quote; me: string | undefined; canWrite: boolean; /** It arrived while somebody was looking. */ isNew: boolean; today: string; wanted: string; isCurrent: boolean;
  onDelete: () => void; onBlock: () => void; onReact: (kind: ReactionKind | undefined) => void; onDraft: (kind: "answer" | "edit") => void; onShowQuoted?: () => void;
}) {
  const colours = useColours();
  const router = useRouter();
  const { accountId, name, text, time, isDeleted, isEdited, photoId, reactions } = message;
  const isMine = accountId === me;
  const words = isDeleted ? "This message was deleted" : text;
  const clock = `${isEdited ? "edited " : ""}${formatClock(time)}`;
  const given = me === undefined ? undefined : reactionOf(reactions, me);
  const tellWho = () => toast(whoReacted(reactions, me));
  const items: PopItem[] = isDeleted ? [] : [
    ...(canWrite ? [{ label: "Reply", icon: "reply" as const, onSelect: () => onDraft("answer") }] : []),
    // A screen reader sees the message as one thing.
    ...(photoId ? [{ label: "Open the photo", icon: "photos" as const, onSelect: () => router.push({ pathname: "/groups/[groupId]/photos/[photoId]", params: { groupId, photoId } }) }] : []),
    ...(text ? [{ label: "Copy or share", icon: "share" as const, onSelect: () => void Share.share({ message: text }).catch(() => undefined) }] : []),
    ...(isMine && canWrite && canEdit(message) ? [{ label: "Edit", icon: "edit" as const, onSelect: () => onDraft("edit") }] : []),
    ...(reactions.length ? [{ label: "Who reacted", icon: "members" as const, onSelect: tellWho }] : []),
    ...(isMine ? [{ label: "Delete", icon: "trash" as const, isDanger: true, onSelect: onDelete }] : [{ label: "Block this person", icon: "block" as const, onSelect: onBlock }]),
  ];
  const choices = canWrite && !isDeleted ? REACTIONS.map(({ kind, emoji, name: spoken }) => ({ text: emoji, name: spoken, isChosen: kind === given, onSelect: () => onReact(kind === given ? undefined : kind) })) : [];
  const label = `${isMine ? "You" : name}: ${words || "Photo"}, ${clock}`;
  const bubble = (open?: () => void) => (
    <Bubble isMine={isMine} hasTail={isLast} isDeleted={isDeleted} isCurrent={isCurrent}>
      {quote && !isDeleted && <QuoteLine quote={quote} me={me} onShow={onShowQuoted} onHold={open} />}
      {photoId !== "" && <ChatPhoto groupId={groupId} photoId={photoId} label={text || `Photo by ${isMine ? "you" : name}`} onHold={open} />}
      {/* The empty end keeps room for the time in the last line. */}
      <Text style={isDeleted && { color: colours.muted, fontStyle: "italic" }}>
        {piecesOf(words, isDeleted ? "" : wanted).map((piece, i) => (piece.isMatch ? <Text key={i} style={styles.found}>{piece.text}</Text> : piece.text))}
        <Text style={styles.room}>{`${isMine && !isDeleted ? "\u2003\u2003\u2003\u2003\u2003" : "\u2003\u2003\u2003\u2002"}${isEdited ? "\u2003\u2003\u2003" : ""}`}</Text>
      </Text>
      <View style={styles.line}>
        <Text kind="extra" maxFontSizeMultiplier={1.2} style={styles.clock}>{clock}</Text>
        {isMine && !isDeleted && <Icon name="check" size={13} color={colours.muted} />}
      </View>
    </Bubble>
  );
  const content = (
    <View style={[styles.row, isMine && styles.end]}>
      {!isMine && <View style={styles.face}>{isLast && <Face accountId={accountId} name={name} size={32} isColoured />}</View>}
      <View style={[styles.side, isMine && styles.end]}>
        {isFirst && !isMine && <Text kind="label" tone="accent" numberOfLines={1} importantForAccessibility="no" style={styles.name}>{name}</Text>}
        {items.length ? <PopMenu isLong label={label} items={items} choices={choices}>{bubble}</PopMenu> : <View accessible accessibilityLabel={label}>{bubble()}</View>}
        {!isDeleted && reactions.length > 0 && (
          <View style={styles.reactions}>
            {reactions.map(({ kind, people }) => (
              <Pressable
                key={kind} accessibilityRole="button" accessibilityLabel={whoReacted([{ kind, people }], me)} accessibilityHint={kind === given ? "Takes your reaction back" : "Reacts in the same way"} accessibilityState={{ selected: kind === given, disabled: !canWrite }}
                disabled={!canWrite} hitSlop={6} onPress={() => onReact(kind === given ? undefined : kind)} onLongPress={tellWho}
                style={[styles.reaction, { backgroundColor: kind === given ? colours.tint : colours.surface, borderColor: kind === given ? colours.accent : colours.line }]}
              >
                <Text maxFontSizeMultiplier={1.2} style={styles.count}>{`${emojiOf(kind)} ${people.length}`}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </View>
  );
  const row = isMine && !isDeleted ? <SwipeRow icon="trash" onSwipe={onDelete}>{content}</SwipeRow> : content;
  return (
    <View style={{ paddingTop: isFirst ? 12 : 3 }}>
      {day !== undefined && <View style={[styles.day, { backgroundColor: colours.surface }]}><Text kind="extra" style={styles.dayText}>{day === today ? "Today" : day}</Text></View>}
      {isNew ? <Rise>{row}</Rise> : row}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { borderWidth: 2, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 5 },
  tail: { position: "absolute", bottom: -2 },
  found: { color: "#17161f", backgroundColor: "#ffd74a" },
  room: { fontSize: 13 },
  line: { position: "absolute", right: 9, bottom: 4, flexDirection: "row", alignItems: "center", gap: 3 },
  clock: { fontSize: 12, lineHeight: 16 },
  row: { flexDirection: "row", gap: 8, paddingHorizontal: 12 },
  end: { alignItems: "flex-end", justifyContent: "flex-end" },
  face: { width: 32, justifyContent: "flex-end" },
  side: { flexShrink: 1, maxWidth: "80%", alignItems: "flex-start" },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: -4, marginHorizontal: 8, marginBottom: 2 },
  reaction: { minHeight: 28, borderWidth: 1, borderRadius: 14, paddingHorizontal: 9, justifyContent: "center" },
  count: { fontSize: 14, lineHeight: 20 },
  name: { marginLeft: 4, marginBottom: 2, fontSize: 13, lineHeight: 18 },
  day: { alignSelf: "center", marginBottom: 10, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 3 },
  dayText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
});
