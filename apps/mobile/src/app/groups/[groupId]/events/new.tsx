import { useLocalSearchParams, useRouter } from "expo-router";
import { api } from "@/auth";
import { EventForm } from "@/events/event-form";
import { loadWinner } from "@/events/polls";
import { Problem, Screen } from "@/expenses/parts";
import { useFormData } from "@/expenses/use-form-data";
import { unwrap } from "@/lib/api/client";
import { Halves, Loading, Note } from "@/ui/parts";

export default function NewEvent() {
  const router = useRouter();
  const { groupId, poll, option } = useLocalSearchParams<{ groupId: string; poll?: string; option?: string }>();
  const { data, error, reload } = useFormData(`${groupId} ${poll ?? ""} ${option ?? ""}`, async () => {
    const [{ group }, from] = await Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
      poll && option ? loadWinner(api, groupId, poll, option).catch(() => undefined) : undefined,
    ]);
    return { group, from };
  });
  return (
    <Screen section="events">
      <Halves options={["Coming up", "Plan event"]} current={1} onChoose={() => router.replace({ pathname: "/groups/[groupId]/events", params: { groupId } })} />
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data?.from && <Note>{`This event comes from the poll “${data.from.question}”. Choose when it starts.`}</Note>}
      {data && poll && !data.from && <Note tone="warn">This poll cannot become an event at the moment. You can plan one without it.</Note>}
      {data && (data.group?.status === "GROUP_STATUS_ACTIVE" ? <EventForm groupId={groupId} from={data.from} /> : <Note>Events can be planned while the group is active.</Note>)}
    </Screen>
  );
}
