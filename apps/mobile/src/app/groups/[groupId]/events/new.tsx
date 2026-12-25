import { useLocalSearchParams } from "expo-router";
import { api } from "@/auth";
import { EventForm } from "@/events/event-form";
import { Problem, Screen } from "@/expenses/parts";
import { useFormData } from "@/expenses/use-form-data";
import { unwrap } from "@/lib/api/client";
import { Loading, Note } from "@/ui/parts";

export default function NewEvent() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, error, reload } = useFormData(groupId, () => unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })));
  return (
    <Screen title="Plan an event">
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && (data.group?.status === "GROUP_STATUS_ACTIVE" ? <EventForm groupId={groupId} /> : <Note>Events can be planned while the group is active.</Note>)}
    </Screen>
  );
}
