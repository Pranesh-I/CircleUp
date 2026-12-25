import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { AnswerInvitation } from "@/groups/answer";
import { waitingToken } from "@/groups/links";
import { type Schemas, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { countMembers, describeGroupStatus, formatTime } from "@/lib/format";
import { PushPrompt } from "@/push/setup";
import { Button, ErrorNote, Loading, Page, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Groups and the person's invitations (M5). It is also where somebody arrives who still has to register. */
export default function Groups() {
  const router = useRouter();
  const { data, error, reload } = useData("groups", async () => {
    const [groups, mine] = await Promise.all([
      unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 50 } } })),
      // Sent to one of this person's verified addresses. The groups are shown even if this fails.
      unwrap(api.GET("/v1/invitations", { params: { query: { pageSize: 20 } } })).catch(() => undefined),
    ]);
    return { ...groups, invitations: mine?.invitations ?? [] };
  });
  const [more, setMore] = useState<{ after: string; groups: Schemas["Group"][]; next: string }>();
  const later = more && more.after === data?.nextPageToken ? more : undefined;
  const next = later ? later.next : data?.nextPageToken;
  const load = useAction(async (pageToken: string) => unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 50, pageToken } } })));

  const isNew = error instanceof ApiError && error.reason === "ACCOUNT_NOT_REGISTERED";
  const isKnown = data !== undefined;
  // A link that was opened before signing in or registering goes on here.
  useFocusEffect(useCallback(() => { if (isKnown && waitingToken("invite")) router.push("/invite"); }, [isKnown, router]));

  if (isNew) {
    return (
      <Page>
        <Text kind="title">Welcome to CircleUp</Text>
        <Text>Your account is not set up yet. It takes a minute.</Text>
        <Button label="Set up my account" onPress={() => router.push("/register")} />
      </Page>
    );
  }
  // Also after it worked a moment ago: nothing from before may stay on the screen.
  if (error instanceof ApiError && error.reason === "ACCOUNT_NOT_ACTIVE") {
    return (
      <Page>
        <Text kind="title">This account is not active</Text>
        <Text>It was suspended or deleted, so you cannot use CircleUp with it. If you think this is a mistake, contact the organization that invited you.</Text>
        <Button kind="ordinary" label="Go to sign out" onPress={() => router.navigate("/profile")} />
      </Page>
    );
  }
  const groups = [...(data?.groups ?? []), ...(later?.groups ?? [])];
  return (
    <Page>
      <ErrorNote error={error} />
      {!data && !error && <Loading />}
      {!!data?.invitations.length && <Text kind="heading">Invitations for you</Text>}
      {data?.invitations.map((invitation) => (
        <View key={invitation.invitationId} style={{ gap: 12 }}>
          <Row title={invitation.groupName} extra={`From ${invitation.inviterDisplayName || "an unknown member"}. Expires ${formatTime(invitation.expireTime)}`} />
          <AnswerInvitation credential={{ invitationId: invitation.invitationId }} onAnswered={() => void reload()} />
        </View>
      ))}
      {!!data?.invitations.length && <Text kind="heading">Your groups</Text>}
      {data && groups.length === 0 && <Text>You are not in a group yet. Create one, or open an invitation link that somebody sent you.</Text>}
      {groups.map((group) => (
        <Row
          key={group.groupId} title={group.name} extra={`${countMembers(group.memberCount)}, ${describeGroupStatus(group.status).label}`}
          onPress={() => router.push({ pathname: "/groups/[groupId]", params: { groupId: group.groupId } })}
        />
      ))}
      <ErrorNote error={load.error} />
      {!!next && data?.nextPageToken && (
        <Button kind="ordinary" label="Show more groups" busyLabel="Loading" isBusy={load.isPending} onPress={() => void load.run(next, (page) => setMore({
          after: data.nextPageToken, groups: [...(later?.groups ?? []), ...page.groups], next: page.nextPageToken,
        }))} />
      )}
      {data && <Button label="Create a group" onPress={() => router.push("/groups/new")} />}
      {data && <Button kind="ordinary" label="Open an invitation link" onPress={() => router.push("/invite")} />}
      {data && <PushPrompt />}
    </Page>
  );
}
