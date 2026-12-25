import { useRouter } from "expo-router";
import { api } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { countMembers, describeGroupStatus } from "@/lib/format";
import { ErrorNote, Loading, Page, Row, Text } from "@/ui/parts";
import { PushPrompt } from "@/push/setup";
import { useData } from "@/ui/use-data";

export default function Groups() {
  const router = useRouter();
  const { data, error } = useData("groups", () => unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 100 } } })));
  return (
    <Page>
      <ErrorNote error={error} messages={{ ACCOUNT_NOT_REGISTERED: "Finish setting up your account on the web first." }} />
      {data && <PushPrompt />}
      {!data && !error && <Loading />}
      {data?.groups.length === 0 && <Text>You are not in a group yet.</Text>}
      {data?.groups.map((group) => (
        <Row
          key={group.groupId} title={group.name} extra={`${countMembers(group.memberCount)}, ${describeGroupStatus(group.status).label}`}
          onPress={() => router.push({ pathname: "/groups/[groupId]", params: { groupId: group.groupId } })}
        />
      ))}
    </Page>
  );
}
