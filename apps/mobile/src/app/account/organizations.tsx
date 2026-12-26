import { useState } from "react";
import { View } from "react-native";
import { answerInvitation, JOINING, LEAVING, leaveOrganization, loadOrganizations } from "@/account/organizations";
import { api } from "@/auth";
import { Badge, ConfirmAction, Problem, Screen } from "@/expenses/parts";
import type { Schemas } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { Button, Card, ErrorNote, Loading, Note, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Organizations() {
  const { data, error, reload } = useData("organizations", () => loadOrganizations(api));
  const [message, setMessage] = useState<string>();
  const finish = (text: string) => { setMessage(text); void reload(); };
  return (
    <Screen reload={reload}>
      {message && <Note>{message}</Note>}
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && data.invitations.length > 0 && <Text kind="heading">Invitations</Text>}
      {data?.invitations.map((one) => <Card key={one.invitationId}><Invitation invitation={one} onAnswered={finish} /></Card>)}
      {data && <Text kind="heading">Your organizations</Text>}
      {data?.mine.length === 0 && <Text>You do not belong to an organization.</Text>}
      {data?.mine.map(({ organizationId, name, isAdmin }) => (
        <Card key={organizationId}>
          <Row title={name} end={<Badge>{isAdmin ? "Administrator" : "Member"}</Badge>} />
          <ConfirmAction
            label="Leave organization" title={`Leave ${name}?`} confirm="Leave" confirming="Leaving" messages={LEAVING}
            perform={(key) => leaveOrganization(api, organizationId, key)} onDone={() => finish(`You left ${name}.`)} onRefused={() => void reload()}
          >
            {`You can no longer create groups in it${isAdmin ? ", and you are no longer its administrator" : ""}. Your account and your groups stay. You can come back only with a new invitation.`}
          </ConfirmAction>
        </Card>
      ))}
    </Screen>
  );
}

function Invitation({ invitation: { invitationId, organizationName, addressHint, expireTime }, onAnswered }: { invitation: Schemas["OrganizationInvitation"]; onAnswered: (text: string) => void }) {
  const accept = useAction((id: string, key) => answerInvitation(api, id, "accept", key));
  const decline = useAction((id: string, key) => answerInvitation(api, id, "decline", key));
  return (
    <>
      <Row title={organizationName} extra={[`Sent to ${addressHint}`, expireTime && `Valid until ${formatTime(expireTime)}`].filter(Boolean).join("\n")} />
      <ErrorNote error={accept.error ?? decline.error} messages={JOINING} />
      <View style={{ gap: 12 }}>
        <Button
          label="Join organization" spoken={`Join ${organizationName}`} busyLabel="Joining" isBusy={accept.isPending} isDisabled={decline.isPending}
          onPress={() => void accept.run(invitationId, () => onAnswered(`You are now a member of ${organizationName}.`))}
        />
        <Button
          kind="danger" label="Decline" spoken={`Decline the invitation of ${organizationName}`} busyLabel="Declining" isBusy={decline.isPending} isDisabled={accept.isPending}
          onPress={() => void decline.run(invitationId, () => onAnswered(`You declined the invitation of ${organizationName}.`))}
        />
      </View>
    </>
  );
}
