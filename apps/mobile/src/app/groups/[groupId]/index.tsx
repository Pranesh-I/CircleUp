import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { api } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { countMembers, describeGroupStatus } from "@/lib/format";
import { ErrorNote, Loading, Note, Page, Row, Text } from "@/ui/parts";
import { useData } from "@/ui/use-data";

export default function Group() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data, error } = useData(groupId, async () => (await unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }))).group);
  const status = data && describeGroupStatus(data.status);
  return (
    <Page>
      <Stack.Screen options={{ title: data?.name ?? "Group" }} />
      <ErrorNote error={error} />
      {!data && !error && <Loading />}
      {data && <Text kind="extra">{countMembers(data.memberCount)}</Text>}
      {data?.description ? <Text>{data.description}</Text> : null}
      {status?.explanation && <Note>{status.explanation}</Note>}
      {data && <Row title="Members" extra="Who is here, leave, hand over" onPress={() => router.push({ pathname: "/groups/[groupId]/members", params: { groupId } })} />}
      {data && <Row title="Map" extra="Who is where, and meeting places" onPress={() => router.push({ pathname: "/groups/[groupId]/map", params: { groupId } })} />}
      {data && <Row title="Calls" extra="Talk to everybody" onPress={() => router.push({ pathname: "/groups/[groupId]/calls", params: { groupId } })} />}
      {data && <Row title="Photos" extra="See, add and download pictures" onPress={() => router.push({ pathname: "/groups/[groupId]/photos", params: { groupId } })} />}
      {data && <Row title="Expenses" extra="Who paid, and who owes whom" onPress={() => router.push({ pathname: "/groups/[groupId]/expenses", params: { groupId } })} />}
      {data && <Row title="Events" extra="What is planned, and who is coming" onPress={() => router.push({ pathname: "/groups/[groupId]/events", params: { groupId } })} />}
    </Page>
  );
}
