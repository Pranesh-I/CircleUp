import { useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { Linking, Share, View } from "react-native";
import { api } from "@/auth";
import { config } from "@/config";
import { Screen } from "@/expenses/parts";
import { GroupStatus } from "@/groups/frame";
import { linkFor } from "@/groups/links";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CONTACT_HINT, type ContactAddress, invitationText, parseContact, smsHref, whatsAppHref } from "@/lib/contact";
import { formatTime } from "@/lib/format";
import { ConfirmButton, Field } from "@/ui/forms";
import { Button, Card, ErrorNote, Loading, Note, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** The owner invites people, with a link or to an address. Group checks again who may do it. */
export default function Invite() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const pages = useRef(1);
  const { data, error, reload } = useData(groupId, async () => {
    const [{ group }, { account }] = await Promise.all([unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })), unwrap(api.GET("/v1/me"))]);
    if (group?.ownerAccountId !== account?.accountId) return { group, isOwner: false, open: [], hasMore: false };
    const open: Schemas["Invitation"][] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < pages.current && pageToken !== ""; page += 1) {
      const found = await unwrap(api.GET("/v1/groups/{groupId}/invitations", { params: { path: { groupId }, query: { status: "INVITATION_STATUS_PENDING", pageSize: 20, pageToken } } }));
      open.push(...found.invitations);
      pageToken = found.nextPageToken;
    }
    return { group, isOwner: true, open, hasMore: !!pageToken };
  }, 10_000);
  const more = useAction(async () => { pages.current += 1; await reload(); });
  if (!data) return <Screen><ErrorNote error={error} />{!error && <Loading />}</Screen>;
  if (!data.isOwner) return <Screen><Note>Only the owner of the group can invite people.</Note></Screen>;
  return (
    <Screen reload={reload}>
      <ErrorNote error={error} />
      <GroupStatus />
      <InvitationLink groupId={groupId} groupName={data.group!.name} onCreated={() => void reload()} />
      <InviteAddress groupId={groupId} groupName={data.group!.name} onSent={() => void reload()} />
      <Card>
        <Text kind="heading">Open invitations</Text>
        {data.open.length === 0 && <Text kind="extra">There are no open invitations.</Text>}
        {data.open.map(({ invitationId, addressHint, expireTime }) => {
          const label = addressHint || "Invitation link";
          return (
            <View key={invitationId} style={{ gap: 10 }}>
              <Row title={label} extra={`Expires ${formatTime(expireTime)}`} />
              <ConfirmButton
                label={`Withdraw: ${label}`} title="Withdraw this invitation?" explanation="Nobody can join with it any more. You can invite the same person again." confirm="Withdraw" confirming="Withdrawing"
                perform={(key) => unwrap(api.DELETE("/v1/groups/{groupId}/invitations/{invitationId}", { params: { path: { groupId, invitationId }, header: withKey(key) } }))} onDone={() => void reload()}
              />
            </View>
          );
        })}
        {data.hasMore && <Button kind="ordinary" label="Show more" busyLabel="Loading" isBusy={more.isPending} onPress={() => void more.run(undefined)} />}
      </Card>
    </Screen>
  );
}

/** The link stands only in the memory of this page. The phone's share menu hands it to the app that the owner chooses. */
function InvitationLink({ groupId, groupName, onCreated }: { groupId: string; groupName: string; onCreated: () => void }) {
  const [link, setLink] = useState<{ url: string; expires?: string }>();
  const [hasFailed, setFailed] = useState(false);
  const create = useAction((_: null, key) => unwrap(api.POST("/v1/groups/{groupId}/invitations", { params: { path: { groupId }, header: withKey(key) }, body: { channel: "INVITATION_CHANNEL_LINK" } })));
  const share = (url: string) => {
    setFailed(false);
    void Share.share({ message: invitationText(groupName, url) }, { dialogTitle: "Send the invitation" }).catch(() => setFailed(true));
  };
  const start = () => void create.run(null, ({ invitation, token }) => {
    const url = linkFor(config.webOrigin, "invite", token);
    setLink({ url, expires: invitation?.expireTime });
    onCreated();
    share(url);
  });
  return (
    <Card>
      <View><Text kind="heading">Invitation link</Text><Text kind="extra">Create a link and send it yourself, for example in a chat.</Text></View>
      <ErrorNote error={create.error} />
      {hasFailed && <Note tone="warn">The phone could not open its share menu. Press and hold the link to copy it.</Note>}
      {link && (
        <>
          <Text selectable>{link.url}</Text>
          <Text kind="extra">Send it now: it is shown only once. It admits one person, whoever uses it first, until {formatTime(link.expires)}.</Text>
          <Button label="Share this link" onPress={() => share(link.url)} />
        </>
      )}
      <Button kind={link ? "ordinary" : "main"} label={link ? "Create another link" : "Create and share a link"} busyLabel="Creating" isBusy={create.isPending} onPress={start} />
    </Card>
  );
}

/**
 * An email address gets its invitation from CircleUp. A phone number gets a link that the owner sends from this phone:
 * CircleUp has no provider for text messages, and a new person could not verify the number either.
 */
function InviteAddress({ groupId, groupName, onSent }: { groupId: string; groupName: string; onSent: () => void }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const [ready, setReady] = useState<{ phone: string; message: string }>();
  const [hasFailed, setFailed] = useState(false);
  const openApp = (href: string) => { setFailed(false); Linking.openURL(href).catch(() => setFailed(true)); };
  const send = useAction(({ kind, address }: ContactAddress, key) => unwrap(api.POST("/v1/groups/{groupId}/invitations", {
    params: { path: { groupId }, header: withKey(key) }, body: kind === "email" ? { channel: "INVITATION_CHANNEL_EMAIL", address } : { channel: "INVITATION_CHANNEL_LINK" },
  })));
  function submit() {
    const contact = parseContact(text.trim());
    setSentTo(undefined);
    setReady(undefined);
    setFailed(false);
    setProblem(contact ? undefined : CONTACT_HINT);
    if (contact) void send.run(contact, ({ token }) => {
      setText("");
      if (contact.kind === "email") setSentTo(contact.address);
      else setReady({ phone: contact.address, message: invitationText(groupName, linkFor(config.webOrigin, "invite", token)) });
      onSent();
    });
  }
  return (
    <Card>
      <Text kind="heading">Invite by email or phone</Text>
      <ErrorNote error={send.error} messages={{ RESOURCE_EXHAUSTED: "Too many invitations were sent in the last 24 hours. Try again later, or create an invitation link instead." }} />
      {/* Whether the address belongs to an account is not known here, and must not be. */}
      {sentTo && <Note>{`We are sending an invitation to ${sentTo}. It also waits in CircleUp for whoever signs in with this address.`}</Note>}
      {ready && (
        <>
          <Note>{`The invitation for ${ready.phone} is ready. Send it now: the link is shown only once, and admits one person.`}</Note>
          {hasFailed && <Note tone="warn">The phone could not open that app. Try the other one.</Note>}
          <Button label="Send as a text message" onPress={() => openApp(smsHref(ready.phone, ready.message))} />
          <Button kind="ordinary" label="Send with WhatsApp" onPress={() => openApp(whatsAppHref(ready.phone, ready.message))} />
        </>
      )}
      <Field
        label="Email address or phone number" value={text} onChangeText={setText} error={problem} maxLength={320} autoCapitalize="none" autoCorrect={false} autoComplete="off" keyboardType="email-address"
        hint="They do not need an account yet. An email address gets an email. For a phone number, you send the invitation yourself."
      />
      <Button kind="ordinary" label="Invite" busyLabel="Inviting" isBusy={send.isPending} onPress={submit} />
    </Card>
  );
}
