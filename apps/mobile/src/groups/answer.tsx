import { useRouter } from "expo-router";
import { View } from "react-native";
import { api } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import { Button, ErrorNote } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

/** Exactly one of the two, as the contract requires. */
export type Credential = { token: string } | { invitationId: string };

/** Accept or decline. The group's rules are checked when accepting, so a refusal can still come here. */
export function AnswerInvitation({ credential, onAnswered }: { credential: Credential; onAnswered: () => void }) {
  const router = useRouter();
  const accept = useAction((body: Credential, key) => unwrap(api.POST("/v1/invitations/accept", { params: { header: withKey(key) }, body })));
  const decline = useAction((body: Credential, key) => unwrap(api.POST("/v1/invitations/decline", { params: { header: withKey(key) }, body })));
  return (
    <View style={{ gap: 12 }}>
      <ErrorNote error={accept.error ?? decline.error} messages={{ CONTACT_NOT_VERIFIED: "Verify the address that was invited in your profile on the web first." }} />
      <Button
        label="Join group" busyLabel="Joining" isBusy={accept.isPending} isDisabled={decline.isPending}
        onPress={() => void accept.run(credential, ({ group }) => {
          onAnswered();
          if (group) router.push({ pathname: "/groups/[groupId]", params: { groupId: group.groupId } });
        })}
      />
      <Button kind="danger" label="Decline" busyLabel="Declining" isBusy={decline.isPending} isDisabled={accept.isPending} onPress={() => void decline.run(credential, onAnswered)} />
    </View>
  );
}
