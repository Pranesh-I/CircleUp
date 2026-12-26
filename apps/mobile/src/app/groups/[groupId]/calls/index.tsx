import { useLocalSearchParams, useRouter } from "expo-router";
import { api } from "@/auth";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CLOSED, describeLength, isOver, kindOf, withStatus } from "@/lib/calls";
import { Button, Card, ErrorNote, Loading, Page, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Calls() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data, error } = useData(groupId, () => unwrap(api.GET("/v1/groups/{groupId}/calls", { params: { path: { groupId }, query: { pageSize: 20 } } })), 5_000);
  const open = (callId: string) => router.push({ pathname: "/groups/[groupId]/calls/[callId]", params: { groupId, callId } });
  // If a call goes on already, the API returns that one.
  const start = useAction((kind: Schemas["CallKind"], key) => unwrap(api.POST("/v1/groups/{groupId}/calls", { params: { path: { groupId }, header: withKey(key) }, body: { kind } })));
  const begin = (kind: Schemas["CallKind"]) => void start.run(kind, ({ call }) => { if (call) open(call.callId); });
  const current = data?.calls.find((call) => !isOver(call));
  const earlier = data?.calls.filter(isOver) ?? [];
  return (
    <Page section="calls">
      <ErrorNote error={start.error ?? error} messages={CLOSED} />
      {!data && !error && <Loading />}
      {current && <Card><Row title={`${kindOf(current)} going on`} extra={`${withStatus(current, "JOINED").length} in the call`} onPress={() => open(current.callId)} /></Card>}
      {data && !current && (
        <Card>
          <Text kind="heading">Start a call</Text>
          <Text kind="extra">It rings for all members at once.</Text>
          <Button label="Start an audio call" icon="calls" busyLabel="Starting" isBusy={start.isPending} onPress={() => begin("CALL_KIND_AUDIO")} />
          <Button kind="ordinary" label="Start a video call" icon="camera" busyLabel="Starting" isBusy={start.isPending} onPress={() => begin("CALL_KIND_VIDEO")} />
        </Card>
      )}
      {earlier.length > 0 && (
        <Card>
          <Text kind="heading">Earlier calls</Text>
          {earlier.map((call) => <Row key={call.callId} title={kindOf(call)} extra={describeLength(call)} />)}
        </Card>
      )}
    </Page>
  );
}
