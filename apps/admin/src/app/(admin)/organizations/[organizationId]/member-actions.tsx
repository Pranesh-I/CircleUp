"use client";

import { useRef } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Icon } from "@/components/icon";
import { useOutcome } from "@/components/outcome";
import { PopMenu } from "@/components/pop-menu";
import { type ApiClient, unwrap, withKey } from "@/lib/api/client";

/** What this administrator may do with one member. An administrator from outside may only appoint one, with a reason. */
export function MemberActions({ organizationId, organization, accountId, name, isAdmin, isMe, isOwn }: {
  organizationId: string; organization: string; accountId: string; name: string; isAdmin: boolean; isMe: boolean; isOwn: boolean;
}) {
  const say = useOutcome();
  const role = useRef<() => void>(null);
  const remove = useRef<() => void>(null);
  const path = { organizationId, accountId };
  const setRole = (role: "ADMIN" | "MEMBER") => (api: ApiClient, key: string, reason: string) =>
    unwrap(api.PUT("/v1/organizations/{organizationId}/members/{accountId}", { params: { path, header: withKey(key) }, body: { role: `ORGANIZATION_ROLE_${role}`, ...(reason && { reason }) } }));
  const messages = { ACCOUNT_NOT_ACTIVE: "This account is not active, so it cannot become an administrator." };
  if (!isOwn && isAdmin) return "None";
  return (
    <>
      <PopMenu
        label={isMe ? "Options for yourself" : `Options for ${name}`} className="round-button"
        items={[
          isAdmin
            ? { label: isMe ? "Stop being an administrator" : "Make ordinary member", icon: "person", onSelect: () => role.current?.() }
            : { label: "Make administrator", icon: "rules", onSelect: () => role.current?.() },
          ...(isOwn ? [{ label: isMe ? "Remove yourself" : "Remove", icon: "leave" as const, isDanger: true, onSelect: () => remove.current?.() }] : []),
        ]}
      >
        <Icon name="more" />
      </PopMenu>
      {!isAdmin && (
        <ConfirmAction
          key="appoint" opener={role} label="Make administrator" variant="secondary" version="member"
          title={`Make ${name} an administrator of ${organization}?`} reason={isOwn ? undefined : "Reason"} confirm="Make administrator" confirming="Saving" messages={messages}
          perform={setRole("ADMIN")} onDone={() => say(`${name} is now an administrator.`)}
        >
          <p>They can then change its rules, members and invitations, suspend its groups, handle its reports and look at reported photos.</p>
        </ConfirmAction>
      )}
      {isOwn && isAdmin && (
        <ConfirmAction
          key="dismiss" opener={role} label="Make member" variant="secondary" version="administrator"
          title={isMe ? `Stop being an administrator of ${organization}?` : `Take the administrator role from ${name}?`} confirm={isMe ? "Stop being an administrator" : "Make member"} confirming="Saving"
          perform={setRole("MEMBER")} onDone={() => say(`${name} is now an ordinary member.`)}
        >
          <p>{isMe ? "You lose access to everything about this organization here at once. Another administrator has to give you the role back." : `They stay a member of ${organization}, and can no longer administer it from the next request on.`}</p>
        </ConfirmAction>
      )}
      {isOwn && (
        <ConfirmAction
          key="remove" opener={remove} isFinal removes="tr" label="Remove" title={isMe ? `Leave ${organization}?` : `Remove ${name} from ${organization}?`} confirm={isMe ? "Leave now" : "Remove now"} confirming="Removing"
          perform={(api, key) => unwrap(api.DELETE("/v1/organizations/{organizationId}/members/{accountId}", { params: { path, header: withKey(key) } }))}
          onDone={() => say(`${name} is no longer a member.`)}
        >
          <p>{isMe ? "Your membership and your administrator role end at once." : "Their membership ends at once, and the administrator role if they have it."} The account and its groups stay. To come back, a new invitation is needed.</p>
          <p>This is written to the audit log.</p>
        </ConfirmAction>
      )}
    </>
  );
}
