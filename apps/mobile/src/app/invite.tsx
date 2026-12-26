import { useRouter } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import { api } from "@/auth";
import { AnswerInvitation } from "@/groups/answer";
import { forgetToken, keepLink, waitingToken } from "@/groups/links";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { countMembers, formatTime } from "@/lib/format";
import { Field } from "@/ui/forms";
import { Button, ErrorNote, Loading, Page, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

/** An invitation from a link (M3). Without one, the link can be pasted. */
export default function Invite() {
  const router = useRouter();
  const [token, setToken] = useState(() => waitingToken("invite"));
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const leave = () => { forgetToken("invite"); router.replace("/"); };
  if (token) return <Preview key={token} token={token} onAnswered={() => { forgetToken("invite"); router.dismissTo("/"); }} onClose={leave} />;
  return (
    <Page footer={(
      <Button label="Open invitation" onPress={() => {
        if (keepLink(text) === "invite") setToken(waitingToken("invite"));
        else setProblem("Paste the complete link that you received. It contains /invite#");
      }} />
    )}>
      <Text>Paste the invitation link that somebody sent you.</Text>
      <Field label="Invitation link" autoCapitalize="none" autoCorrect={false} multiline value={text} error={problem} onChangeText={setText} />
    </Page>
  );
}

function Preview({ token, onAnswered, onClose }: { token: string; onAnswered: () => void; onClose: () => void }) {
  const [preview, setPreview] = useState<Schemas["ResolveInvitationResponse"]>();
  const resolve = useAction((value: string, key) => unwrap(api.POST("/v1/invitations/resolve", { params: { header: withKey(key) }, body: { token: value } })));
  const start = useEffectEvent(() => resolve.run(token, setPreview));
  useEffect(() => { void start(); }, []);
  const invitation = preview?.invitation;
  if (!invitation) {
    return (
      <Page>
        <ErrorNote error={resolve.error} />
        {resolve.error ? <><Button label="Try again" onPress={() => void resolve.run(token, setPreview)} /><Button kind="ordinary" label="Go to your groups" onPress={onClose} /></> : <Loading label="Opening your invitation" />}
      </Page>
    );
  }
  return (
    <Page>
      <Text kind="title">Join {invitation.groupName}?</Text>
      <Text>{invitation.inviterDisplayName || "An unknown member"} invited you. The group has {countMembers(preview.memberCount)}.</Text>
      <Text kind="extra">Members will see your name. The invitation expires {formatTime(invitation.expireTime)}.</Text>
      <AnswerInvitation credential={{ token }} onAnswered={onAnswered} />
    </Page>
  );
}
