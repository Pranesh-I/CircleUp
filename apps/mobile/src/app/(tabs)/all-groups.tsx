import { useRouter } from "expo-router";
import { useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "@/auth";
import { AnswerInvitation } from "@/groups/answer";
import { GroupCard } from "@/groups/group-card";
import { rememberGroups } from "@/groups/known";
import { loadMine } from "@/groups/load";
import { type Schemas, unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { PushPrompt } from "@/push/setup";
import { Field } from "@/ui/forms";
import { Button, Card, ErrorNote, Loading, Page, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

const SEARCH_FROM = 4;

export default function AllGroups() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const { data, error, reload } = useData("groups", loadMine);
  const [more, setMore] = useState<{ after: string; groups: Schemas["Group"][]; next: string }>();
  const later = more && more.after === data?.nextPageToken ? more : undefined;
  const next = later ? later.next : data?.nextPageToken;
  const load = useAction(async (pageToken: string) => unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 50, pageToken } } })));
  const groups = [...(data?.groups ?? []), ...(later?.groups ?? [])];
  const words = search.trim().toLowerCase();
  const found = groups.filter((group) => `${group.name}\n${group.description}`.toLowerCase().includes(words));
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
      <Page>
        <Text kind="title">All groups</Text>
        <ErrorNote error={error} />
        {!data && !error && <Loading />}
        {data?.invitations.map((invitation) => (
          <Card key={invitation.invitationId}>
            <Text kind="heading">Join {invitation.groupName}?</Text>
            <Text>{invitation.inviterDisplayName || "An unknown member"} invited you. The invitation expires {formatTime(invitation.expireTime)}.</Text>
            <AnswerInvitation credential={{ invitationId: invitation.invitationId }} onAnswered={() => void reload()} />
          </Card>
        ))}
        {data && <Button label="Create a group" icon="add" onPress={() => router.push("/groups/new")} />}
        {data && <Button kind="ordinary" label="Open an invitation link" onPress={() => router.push("/invite")} />}
        {groups.length >= SEARCH_FROM && <Field label="Search your groups" value={search} onChangeText={setSearch} autoCorrect={false} />}
        {data && groups.length === 0 && <Text>You are not in a group yet.</Text>}
        {groups.length > 0 && found.length === 0 && <Text>{next ? "None of the groups below matches. Show more groups to search in them too." : "No group matches."}</Text>}
        {found.map((group) => <GroupCard key={group.groupId} group={group} onPress={() => router.push({ pathname: "/groups/[groupId]", params: { groupId: group.groupId } })} />)}
        <ErrorNote error={load.error} />
        {!!next && data?.nextPageToken && (
          <Button kind="ordinary" label="Show more groups" busyLabel="Loading" isBusy={load.isPending} onPress={() => void load.run(next, (page) => {
            rememberGroups(page.groups);
            setMore({ after: data.nextPageToken, groups: [...(later?.groups ?? []), ...page.groups], next: page.nextPageToken });
          })} />
        )}
        {data && <PushPrompt />}
      </Page>
    </SafeAreaView>
  );
}
