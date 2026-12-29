import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { api } from "@/auth";
import { Badge } from "@/expenses/parts";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { ConfirmButton } from "@/ui/forms";
import { Icon } from "@/ui/icons";
import { Button, Card, ErrorNote, Text } from "@/ui/parts";
import { radius, useColours } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { useAction } from "@/ui/use-action";
import { countVotes } from "./polls";

/** One question. A press on an option votes, and a press on the chosen one takes the vote back. */
export function PollCard({ poll: loaded, creator, canVote, canManage, reload }: { poll: Schemas["Poll"]; creator: string; canVote: boolean; canManage: boolean; reload: () => void }) {
  const colours = useColours();
  const router = useRouter();
  /** The answer to the last vote, until the page is read again. */
  const [last, setLast] = useState<{ after: Schemas["Poll"]; poll: Schemas["Poll"] }>();
  const poll = last?.after === loaded ? last.poll : loaded;
  const { groupId, pollId } = poll;
  const path = { groupId, pollId };
  const vote = useAction((optionId: string, key) => unwrap(api.PUT("/v1/groups/{groupId}/polls/{pollId}/vote", { params: { path, header: withKey(key) }, body: { optionId } })));
  const total = poll.options.reduce((sum, { votes }) => sum + votes, 0);
  const winners = poll.options.filter(({ optionId }) => poll.leadingOptionIds.includes(optionId));
  const isFixed = !canVote || poll.closed || vote.isPending;
  return (
    <Card>
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Text kind="heading">{poll.question}</Text>
          <Text kind="extra">{`Asked by ${creator}, ${formatTime(poll.createTime)}`}</Text>
        </View>
        {poll.closed && <Badge>Closed</Badge>}
      </View>
      <ErrorNote error={vote.error} messages={{ FAILED_PRECONDITION: "This poll was closed in the meantime. Pull the page down to see the result." }} />
      <View style={{ gap: 8 }}>
        {poll.options.map(({ optionId, text, votes }) => {
          const isMine = optionId === poll.myOptionId;
          const isLeading = poll.leadingOptionIds.includes(optionId);
          return (
            <Pressable
              key={optionId} accessibilityRole="radio" accessibilityLabel={`${text}, ${countVotes(votes)}`} accessibilityState={{ checked: isMine, disabled: isFixed }} disabled={isFixed}
              onPress={() => void vote.run(isMine ? "" : optionId, ({ poll: now }) => { if (now) setLast({ after: loaded, poll: now }); })}
              style={({ pressed }) => [styles.option, { borderColor: isMine ? colours.accent : colours.field, borderWidth: isMine ? 2 : 1 }, pressed && { opacity: 0.8 }]}
            >
              <View style={[styles.bar, { width: `${total ? (votes / total) * 100 : 0}%`, backgroundColor: colours.tint }]} />
              <View style={styles.mark}>{isMine && <Icon name="check" size={18} color={colours.accent} />}</View>
              <Text kind={isLeading ? "label" : "body"} style={{ flex: 1 }}>{text}</Text>
              <Text kind="extra">{countVotes(votes)}</Text>
            </Pressable>
          );
        })}
      </View>
      {poll.closed ? <Text>{!winners.length ? "Nobody voted." : winners.length === 1 ? `“${winners[0]!.text}” won.` : `A tie: ${winners.map(({ text }) => `“${text}”`).join(" and ")}.`}</Text>
      : canVote && <Text kind="extra">{poll.myOptionId ? "Press your choice again to take your vote back." : "Press an option to vote."}</Text>}
      {poll.eventId ? <Button kind="ordinary" icon="events" label="See the event" onPress={() => router.push({ pathname: "/groups/[groupId]/events/[eventId]", params: { groupId, eventId: poll.eventId } })} />
      : poll.closed && canManage && canVote && winners.map(({ optionId, text }) => (
        <Button key={optionId} icon="events" label={`Plan “${text}” as an event`} onPress={() => router.push({ pathname: "/groups/[groupId]/events/new", params: { groupId, poll: pollId, option: optionId } })} />
      ))}
      {!poll.closed && canManage && (
        <ConfirmButton
          kind="ordinary" label="Close the poll" spoken={`Close the poll: ${poll.question}`} title="Close this poll?" confirm="Close the poll" confirming="Closing"
          explanation="Nobody can vote any more, and it cannot be opened again. Then you can plan the winner as an event."
          perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/polls/{pollId}/close", { params: { path, header: withKey(key) } }))}
          onDone={() => { toast("The poll is closed."); reload(); }}
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  option: { minHeight: 50, borderRadius: radius.control, overflow: "hidden", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  bar: { position: "absolute", left: 0, top: 0, bottom: 0 },
  mark: { width: 18 },
});
