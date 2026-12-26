import { useState } from "react";
import { confirmCode, requestCode } from "@/account/profile";
import { api } from "@/auth";
import { Badge, Field, Problem, Screen } from "@/expenses/parts";
import { type Schemas, unwrap } from "@/lib/api/client";
import { CONTACT_HINT, type ContactAddress, parseContact } from "@/lib/contact";
import { Button, Card, ErrorNote, Loading, Note, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Nobody knows here whether a code arrives: that depends on a mail or SMS provider. So nothing on this page says that one did. */
const REQUESTED = "We asked for a code. If none arrives, CircleUp cannot send messages to this address at the moment. It then stays unverified.";
const REFUSALS = { RESOURCE_EXHAUSTED: "Wait a minute before you ask for another code. At most 5 addresses can wait for one." };

export default function Contacts() {
  const { data: contacts, error, reload } = useData("contacts", async () => (await unwrap(api.GET("/v1/me"))).account?.contacts ?? []);
  return (
    <Screen reload={reload}>
      <Text>Invitations sent to a verified address appear in CircleUp.</Text>
      <Problem error={error} onRetry={reload} />
      {!contacts && !error && <Loading />}
      {contacts?.map((one) => (
        <Card key={one.contactId}>
          <Row title={one.address} end={<Badge>{one.verified ? "Verified" : "Not verified"}</Badge>} />
          {!one.verified && <Verify contact={one} onVerified={reload} />}
        </Card>
      ))}
      {contacts && <Card><Add onAdded={reload} /></Card>}
    </Screen>
  );
}

function Verify({ contact: { contactId, kind, address }, onVerified }: { contact: Schemas["Contact"]; onVerified: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const [wasAsked, setAsked] = useState(false);
  const confirm = useAction((typed: string, key) => confirmCode(api, contactId, typed, key));
  const again = useAction((to: ContactAddress, key) => requestCode(api, to, key));
  function submit() {
    const typed = code.trim();
    setProblem(typed ? undefined : "Enter the code.");
    if (typed) void confirm.run(typed, () => void onVerified());
  }
  return (
    <>
      <Field label={`Code for ${address}`} keyboardType="number-pad" autoComplete="one-time-code" maxLength={12} value={code} error={problem} onChangeText={setCode} />
      <ErrorNote error={confirm.error} messages={{ CONTACT_NOT_VERIFIED: "The code is wrong or has expired. Check it, or ask for a new one." }} />
      <Button label="Verify" busyLabel="Checking" isBusy={confirm.isPending} isDisabled={again.isPending} onPress={submit} />
      <ErrorNote error={again.error} messages={REFUSALS} />
      {wasAsked && !again.isPending && again.error === undefined && <Note>{REQUESTED} An older code no longer works.</Note>}
      <Button
        kind="ordinary" label="Ask for a new code" busyLabel="Asking" isBusy={again.isPending} isDisabled={confirm.isPending}
        onPress={() => void again.run({ kind: kind === "CONTACT_KIND_EMAIL" ? "email" : "phone", address }, () => setAsked(true))}
      />
    </>
  );
}

function Add({ onAdded }: { onAdded: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const [wasAsked, setAsked] = useState(false);
  const add = useAction((to: ContactAddress, key) => requestCode(api, to, key));
  function submit() {
    const to = parseContact(text.trim());
    setAsked(false);
    setProblem(to ? undefined : CONTACT_HINT);
    if (to) void add.run(to, () => { setText(""); setAsked(true); void onAdded(); });
  }
  return (
    <>
      <Field
        label="Add an email address or phone number" hint="You verify it with a code." keyboardType="email-address" autoCapitalize="none" autoCorrect={false} value={text} error={problem}
        editable={!add.isPending} onChangeText={setText}
      />
      <ErrorNote error={add.error} messages={REFUSALS} />
      {wasAsked && <Note>{REQUESTED}</Note>}
      <Button kind="ordinary" label="Add and ask for a code" busyLabel="Adding" isBusy={add.isPending} onPress={submit} />
    </>
  );
}
