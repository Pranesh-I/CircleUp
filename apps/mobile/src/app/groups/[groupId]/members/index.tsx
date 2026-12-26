import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { ReportButton } from "@/groups/report-button";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { describeLastSeen, formatDate } from "@/lib/format";
import { allMembers, loadNames, UNKNOWN } from "@/lib/people";
import { ConfirmButton } from "@/ui/forms";
import { Button, Card, ErrorNote, Face, Loading, Note, Page, Row, Text } from "@/ui/parts";
import { useData } from "@/ui/use-data";

/** Members, leave, remove, hand over the group (M7). Group checks again who may do what. */
export default function Members() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const path = { groupId };
  const router = useRouter();
  const [message, setMessage] = useState<string>();
  const { data, error, reload } = useData(groupId, async () => {
    const [{ group }, { account }, members] = await Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path } })), unwrap(api.GET("/v1/me")), allMembers(api, groupId),
    ]);
    return group && { group, me: account?.accountId, members, names: await loadNames(api, members.map((one) => one.accountId)), now: Date.now() };
  }, 30_000);
  if (!data) return <Page section="members"><ErrorNote error={error} />{!error && <Loading />}</Page>;
  const { group, me, members, names, now } = data;
  const isOwner = group.ownerAccountId === me;
  const isAlone = members.length <= 1;
  const canManage = isOwner && group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";
  const finish = (text: string) => { setMessage(text); void reload(); };
  return (
    <Page section="members">
      <ErrorNote error={error} />
      {message && <Note>{message}</Note>}
      {canManage && <Button label="Invite people" icon="add" onPress={() => router.push({ pathname: "/groups/[groupId]/invite", params: { groupId } })} />}
      <Card>
      <Text kind="heading">Members</Text>
      {members.map(({ accountId, joinTime, online, lastSeenTime }) => {
        const name = names[accountId] ?? UNKNOWN;
        return (
          <View key={accountId} style={{ gap: 12 }}>
            <Row
              title={accountId === me ? `${name} (you)` : name} extra={[online || accountId === me ? "Online now" : describeLastSeen(lastSeenTime, now), `Joined ${formatDate(joinTime)}`].filter(Boolean).join("\n")} face={<Face accountId={accountId} name={names[accountId] ?? ""} />}
              end={accountId === group.ownerAccountId && <Text kind="extra">Owner</Text>}
            />
            {me && accountId !== me && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {canManage && <>
                <ConfirmButton
                  kind="ordinary" label="Make owner" spoken={`Make ${name} the owner`} title={`Make ${name} the owner?`} confirm="Make owner" confirming="Changing"
                  explanation={`${name} will decide who can join ${group.name} and who has to leave. You stay in the group as a member. Only ${name} can give it back to you.`}
                  messages={{ NOT_A_MEMBER: "This person is no longer in the group.", FAILED_PRECONDITION: "This person cannot own the group at the moment. Choose somebody else." }}
                  perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/transfer-ownership", { params: { path, header: withKey(key) }, body: { newOwnerAccountId: accountId } }))}
                  onDone={() => finish(`${name} is now the owner of this group.`)}
                />
                <ConfirmButton
                  label="Remove" spoken={`Remove ${name}`} title={`Remove ${name} from ${group.name}?`} confirm="Remove" confirming="Removing"
                  explanation="They lose access to the group's photos, calls, events and locations at once. Debts between them and other members stay, and can still be settled."
                  perform={(key) => unwrap(api.DELETE("/v1/groups/{groupId}/members/{accountId}", { params: { path: { groupId, accountId }, header: withKey(key) } })).catch((failure: unknown) => {
                    // Already gone, for example after a lost answer. 403 would mean that the owner is.
                    if (failure instanceof ApiError && failure.status === 404 && failure.reason === "NOT_A_MEMBER") return;
                    throw failure;
                  })}
                  onDone={() => finish(`${name} is no longer in this group.`)}
                />
                </>}
                <ReportButton title={`Report ${name}`} spoken={`Report ${name}`} subject="ACCOUNT" subjectId={accountId} groupId={groupId} />
              </View>
            )}
          </View>
        );
      })}
      </Card>
      <Card>
      <Text kind="heading">Leave this group</Text>
      {isOwner && !isAlone ? (
        <Text>{canManage ? "You own this group. Make another member the owner first. Then you can leave."
          : "You own this group, and it cannot be handed over in its current state. You can leave once it is active again and has another owner."}</Text>
      ) : (
        <>
          <Text>{isOwner ? "You are the only member, so leaving also closes the group." : "You can come back only with a new invitation."}</Text>
          <ConfirmButton
            label={isOwner ? "Leave and close group" : "Leave group"} title={isOwner ? `Leave and close ${group.name}?` : `Leave ${group.name}?`}
            confirm={isOwner ? "Leave and close" : "Leave"} confirming="Leaving"
            explanation={`You lose access to the group's photos, calls, events and locations at once. Your own debts stay, and you can still settle them.${isOwner ? " A closed group cannot be opened again." : ""}`}
            perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/leave", { params: { path, header: withKey(key) } }))}
            onDone={() => router.dismissTo("/")}
          />
        </>
      )}
      </Card>
      {me && !isOwner && (
        <Card>
          <Text kind="heading">Report this group</Text>
          <Text>Tell the administrators if something is wrong here.</Text>
          <ReportButton title={`Report ${group.name}`} spoken="Report this group" subject="GROUP" subjectId={groupId} groupId={groupId} />
        </Card>
      )}
    </Page>
  );
}
