import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { api } from "@/auth";
import { loadEvents } from "@/events/load";
import { answerLabel, CLOSED, eventLabel } from "@/events/status";
import { describeTimes } from "@/events/time";
import { Badge, Problem, Screen } from "@/expenses/parts";
import { monthOf } from "@/lib/event-time";
import { Button, Card, Empty, Halves, Loading, Note, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Events() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const [chosen, setChosen] = useState<string>();
  const month = chosen ? monthOf(chosen) : undefined;
  const pages = useRef(1);
  const { data, error, reload } = useData(`${groupId} ${chosen ?? ""}`, () => loadEvents(api, groupId, chosen, pages.current));
  const more = useAction(async () => {
    pages.current += 1;
    await reload();
  });
  const show = (next: string | undefined) => {
    pages.current = 1;
    setChosen(next);
  };
  const list = typeof data?.list === "object" ? data.list : undefined;
  return (
    <Screen section="events" reload={reload}>
      <Halves options={["Coming up", "Plan event"]} current={0} onChoose={() => router.replace({ pathname: "/groups/[groupId]/events/new", params: { groupId } })} />
      {list && <Button kind="ordinary" icon="poll" label="Polls" onPress={() => router.push({ pathname: "/groups/[groupId]/events/polls", params: { groupId } })} />}
      <Problem error={error} onRetry={reload} />
      {typeof data?.list === "string" && <Note>{CLOSED[data.list]}</Note>}
      {list && !data?.isActive && <Note>Events can be planned and answered while the group is active.</Note>}
      <Card>
      {month && <Text kind="heading">{month.name}</Text>}
      {!data && !error && <Loading />}
      {list?.items.length === 0 && <Empty icon="events">{month ? "There are no events in this month." : "Nothing is planned yet."}</Empty>}
      {list?.items.map((event) => {
        const label = eventLabel(event.status);
        const answer = answerLabel(event.myRsvp);
        return (
          <Row
            key={event.eventId} title={event.title} extra={[describeTimes(event), event.place?.name, answer && `Your answer: ${answer}`].filter(Boolean).join("\n")}
            end={label && <Badge>{label}</Badge>} onPress={() => router.push({ pathname: "/groups/[groupId]/events/[eventId]", params: { groupId, eventId: event.eventId } })}
          />
        );
      })}
      {list?.next ? <Button kind="ordinary" label="Show more" busyLabel="Loading" isBusy={more.isPending} onPress={() => void more.run(undefined)} /> : null}
      </Card>
      {month ? (
        <>
          <Button kind="ordinary" label="Month before" onPress={() => show(month.previous)} />
          <Button kind="ordinary" label="Month after" onPress={() => show(month.next)} />
          <Button kind="ordinary" label="Coming up" onPress={() => show(undefined)} />
        </>
      ) : list && <Button kind="ordinary" label="Browse by month" onPress={() => show(new Date().toISOString().slice(0, 7))} />}
    </Screen>
  );
}
