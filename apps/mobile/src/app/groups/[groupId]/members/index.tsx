import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { api } from "@/auth";
import { BlockDialog, unblock } from "@/groups/block";
import { MuteGroup } from "@/groups/mute-group";
import { ReportButton } from "@/groups/report-button";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { describeLastSeen, localDay } from "@/lib/format";
import { allMembers, loadNames, UNKNOWN } from "@/lib/people";
import { ConfirmButton, ConfirmDialog } from "@/ui/forms";
import { Icon } from "@/ui/icons";
import { glide } from "@/ui/motion";
import { Button, Card, ErrorNote, Face, Loading, Page, Row, Text } from "@/ui/parts";
import { PopMenu } from "@/ui/pop-menu";
import { SwipeRow } from "@/ui/swipe-row";
import { useColours } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { useData } from "@/ui/use-data";

/** Members, leave, remove, hand over the group (M7). Group checks again who may do what. */
export default function Members() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const path = { groupId };
  const router = useRouter();
  const { data, error, reload } = useData(groupId, async () => {
    const [{ group }, { account }, members, blocked, isMuted] = await Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path } })), unwrap(api.GET("/v1/me")), allMembers(api, groupId),
      // The members are shown even if this fails.
      unwrap(api.GET("/v1/me/blocks")).then(({ accounts }) => accounts.map(({ accountId }) => accountId), (): string[] => []),
      // Without an answer, only the switch is missing.
      unwrap(api.GET("/v1/me/notification-preferences")).then(({ preferences }) => preferences?.mutedGroupIds?.includes(groupId.toLowerCase()) ?? false, () => undefined),
    ]);
    return group && { group, me: account?.accountId, members, blocked, isMuted, names: await loadNames(api, members.map((one) => one.accountId)), now: Date.now() };
  }, 30_000);
  if (!data) return <Page section="members"><ErrorNote error={error} />{!error && <Loading />}</Page>;
  const { group, me, members, blocked, isMuted, names, now } = data;
  const isOwner = group.ownerAccountId === me;
  const isAlone = members.length <= 1;
  const canManage = isOwner && group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";
  const finish = (text: string) => { toast(text); void reload().finally(glide); };
  return (
    <Page section="members">
      <ErrorNote error={error} />
      {canManage && <Button label="Invite people" icon="add" onPress={() => router.push({ pathname: "/groups/[groupId]/invite", params: { groupId } })} />}
      <Card>
        <Text kind="heading">Members</Text>
        {members.map(({ accountId, joinTime, online, lastSeenTime }) => (
          <Member
            key={accountId} accountId={accountId} name={names[accountId] ?? UNKNOWN} isMe={accountId === me} isOwner={accountId === group.ownerAccountId} isOnline={online || accountId === me}
            extra={[online || accountId === me ? "Online now" : describeLastSeen(lastSeenTime, now), `Joined ${localDay(joinTime)}`].filter(Boolean).join("\n")}
            groupId={groupId} groupName={group.name} canManage={canManage} canReport={me !== undefined} isBlocked={blocked.includes(accountId)} onDone={finish}
          />
        ))}
      </Card>
      {isMuted !== undefined && <MuteGroup groupId={groupId} isMuted={isMuted} />}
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
            confirm={isOwner ? "Leave and close" : "Leave"} confirming="Leaving" isHeld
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

/** What can be done with somebody is in the menu. Pulling the row to the left asks about removing them, too. */
function Member({ accountId, name, extra, isMe, isOwner, isOnline, groupId, groupName, canManage, canReport, isBlocked, onDone }: {
  accountId: string; name: string; extra: string; isMe: boolean; isOwner: boolean; isOnline: boolean; groupId: string; groupName: string; canManage: boolean; canReport: boolean; isBlocked: boolean; onDone: (text: string) => void;
}) {
  const colours = useColours();
  const router = useRouter();
  const [asked, setAsked] = useState<"owner" | "remove" | "block" | "unblock">();
  const close = () => setAsked(undefined);
  const hasMenu = canReport && !isMe;
  const row = (
    <Row
      title={isMe ? `${name} (you)` : name} extra={isBlocked ? `${extra}\nBlocked by you` : extra}
      face={<View><Face accountId={accountId} name={name === UNKNOWN ? "" : name} isColoured />{isOnline && <View style={[styles.dot, { borderColor: colours.surface }]} />}</View>}
      end={(isOwner || hasMenu) && (
        <View style={styles.end}>
          {isOwner && <Text kind="extra">Owner</Text>}
          {hasMenu && (
            <PopMenu
              label={`Options for ${name}`} style={styles.more}
              items={[
                ...(canManage ? [{ label: "Make owner", icon: "check" as const, onSelect: () => setAsked("owner") }] : []),
                { label: "Report", icon: "flag", onSelect: () => router.push({ pathname: "/groups/[groupId]/report", params: { subject: "ACCOUNT", subjectId: accountId, groupId, title: `Report ${name}` } }) },
                { label: isBlocked ? "Unblock" : "Block", icon: "block", onSelect: () => setAsked(isBlocked ? "unblock" : "block") },
                ...(canManage ? [{ label: "Remove", icon: "trash" as const, isDanger: true, onSelect: () => setAsked("remove") }] : []),
              ]}
            >
              <Icon name="more" color={colours.ink} />
            </PopMenu>
          )}
        </View>
      )}
    />
  );
  return (
    <>
      {canManage && !isMe ? <SwipeRow icon="trash" onSwipe={() => setAsked("remove")}>{row}</SwipeRow> : row}
      <ConfirmDialog
        isOpen={asked === "owner"} onClose={close} kind="ordinary" title={`Make ${name} the owner?`} confirm="Make owner" confirming="Changing"
        explanation={`${name} will decide who can join ${groupName} and who has to leave. You stay in the group as a member. Only ${name} can give it back to you.`}
        messages={{ NOT_A_MEMBER: "This person is no longer in the group.", FAILED_PRECONDITION: "This person cannot own the group at the moment. Choose somebody else." }}
        perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/transfer-ownership", { params: { path: { groupId }, header: withKey(key) }, body: { newOwnerAccountId: accountId } }))}
        onDone={() => onDone(`${name} is now the owner of this group.`)}
      />
      <BlockDialog isOpen={asked === "block"} name={name} target={{ blockedAccountId: accountId }} onClose={close} onDone={() => onDone(`${name} is blocked.`)} />
      <ConfirmDialog
        isOpen={asked === "unblock"} onClose={close} kind="ordinary" title={`Unblock ${name}?`} confirm="Unblock" confirming="Unblocking"
        explanation="You see their chat messages again, and they can invite you to groups again." perform={(key) => unblock(accountId, key)} onDone={() => onDone(`${name} is no longer blocked.`)}
      />
      <ConfirmDialog
        isOpen={asked === "remove"} onClose={close} isHeld title={`Remove ${name} from ${groupName}?`} confirm="Remove" confirming="Removing"
        explanation="They lose access to the group's photos, calls, events and locations at once. Debts between them and other members stay, and can still be settled."
        perform={(key) => unwrap(api.DELETE("/v1/groups/{groupId}/members/{accountId}", { params: { path: { groupId, accountId }, header: withKey(key) } })).catch((failure: unknown) => {
          // Already gone, for example after a lost answer. 403 would mean that the owner is.
          if (failure instanceof ApiError && failure.status === 404 && failure.reason === "NOT_A_MEMBER") return;
          throw failure;
        })}
        onDone={() => onDone(`${name} is no longer in this group.`)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  end: { flexDirection: "row", alignItems: "center", gap: 4 },
  more: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", right: -2, bottom: -2, width: 14, height: 14, borderRadius: 7, borderWidth: 2, backgroundColor: "#1fb35c" },
});
