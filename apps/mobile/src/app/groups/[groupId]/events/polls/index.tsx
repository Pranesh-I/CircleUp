import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef } from "react";
import { api } from "@/auth";
import { PollCard } from "@/events/poll-card";
import { CLOSED_POLLS, loadPolls } from "@/events/polls";
import { Problem, Screen } from "@/expenses/parts";
import { Button, Card, Empty, Loading, Note, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Polls() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const pages = useRef(1);
  const { data, error, reload } = useData(groupId, () => loadPolls(api, groupId, pages.current), 20_000);
  const more = useAction(async () => {
    pages.current += 1;
    await reload();
  });
  const list = typeof data?.list === "object" ? data.list : undefined;
  return (
    <Screen reload={reload}>
      <Text>Everybody has one vote. The winner can become an event.</Text>
      {list && data?.isActive && <Button icon="add" label="Ask the group" onPress={() => router.push({ pathname: "/groups/[groupId]/events/polls/new", params: { groupId } })} />}
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {typeof data?.list === "string" && <Note>{CLOSED_POLLS[data.list]}</Note>}
      {list && !data?.isActive && <Note>You can ask and vote while the group is active.</Note>}
      {list?.items.length === 0 && <Card><Empty icon="poll">Nobody has asked anything yet.</Empty></Card>}
      {data && list?.items.map((poll) => {
        const isMine = poll.creatorAccountId === data.me;
        return <PollCard key={poll.pollId} poll={poll} creator={isMine ? "you" : data.names[poll.creatorAccountId] || "a former member"} canVote={data.isActive} canManage={isMine || data.isOwner} reload={() => void reload()} />;
      })}
      {list?.next ? <Button kind="ordinary" label="Show more" busyLabel="Loading" isBusy={more.isPending} onPress={() => void more.run(undefined)} /> : null}
    </Screen>
  );
}
