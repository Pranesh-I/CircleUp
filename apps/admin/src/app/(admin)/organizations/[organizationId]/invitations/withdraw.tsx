"use client";

import { ConfirmAction } from "@/components/confirm-action";
import { useOutcome } from "@/components/outcome";
import { unwrap, withKey } from "@/lib/api/client";

export function Withdraw({ organizationId, invitationId, address }: { organizationId: string; invitationId: string; address: string }) {
  const say = useOutcome();
  return (
    <ConfirmAction
      isFinal removes="tr"
      label="Withdraw" accessibleLabel={`Withdraw the invitation to ${address}`} title={`Withdraw the invitation to ${address}?`} confirm="Withdraw now" confirming="Withdrawing"
      messages={{ INVITATION_INVALID: "This invitation was already answered." }}
      perform={(api, key) => unwrap(api.DELETE("/v1/organizations/{organizationId}/invitations/{invitationId}", { params: { path: { organizationId, invitationId }, header: withKey(key) } }))}
      onDone={() => say(`The invitation to ${address} was withdrawn.`)}
    >
      <p>The link that was sent stops working at once.</p>
    </ConfirmAction>
  );
}
