"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Time } from "@/components/time";
import { Badge, Button, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

type Invitation = Schemas["OrganizationInvitation"];
export interface Organization { organizationId: string; name: string; isAdmin: boolean }

/** One's organizations, and the invitations of others that wait for an answer. With the words of the phone app. */
export function Organizations({ mine, invitations }: { mine: Organization[]; /** Undefined if they could not be loaded. */ invitations?: Invitation[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string>();
  const finish = (text: string) => { setMessage(text); router.refresh(); };
  return (
    <>
      {message && <Notice>{message}</Notice>}
      {!invitations && <Notice>Invitations are temporarily unavailable.</Notice>}
      {!!invitations?.length && (
        <>
          <h3 className="font-medium">Invitations</h3>
          <ul className="mb-4 divide-y divide-line">
            {invitations.map((one) => <li key={one.invitationId} className="py-3"><Answer invitation={one} onAnswered={finish} /></li>)}
          </ul>
        </>
      )}
      {mine.length === 0 ? <p className="text-muted">You do not belong to an organization.</p> : (
        <ul className="divide-y divide-line">
          {mine.map(({ organizationId, name, isAdmin }) => (
            <li key={organizationId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="min-w-0 flex-1 break-words">{name}</span>
              <Badge>{isAdmin ? "Administrator" : "Member"}</Badge>
              <ConfirmAction
                label="Leave" accessibleLabel={`Leave ${name}`} title={`Leave ${name}?`} confirm="Leave" confirming="Leaving…"
                messages={{ LAST_ORGANIZATION_ADMIN: "You are the only administrator. Make another member an administrator first, in the admin portal." }}
                perform={(api, key) => unwrap(api.POST("/v1/organizations/{organizationId}/leave", { params: { path: { organizationId }, header: withKey(key) } })).catch((error: unknown) => {
                  // Left already, for example after a lost answer.
                  if (error instanceof ApiError && (error.reason === "NOT_FOUND" || error.reason === "NOT_A_MEMBER")) return;
                  throw error;
                })}
                onDone={() => finish(`You left ${name}.`)}
              >
                You can no longer create groups in it{isAdmin && ", and you are no longer its administrator"}. Your account and your groups stay. You can come back only with a new invitation.
              </ConfirmAction>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Answer({ invitation: { invitationId, organizationName, addressHint, expireTime }, onAnswered }: { invitation: Invitation; onAnswered: (text: string) => void }) {
  const [isDone, setDone] = useState(false);
  const { run, pending, error } = useAction((api, answer: "accept" | "decline", key) => unwrap<unknown>(answer === "accept"
    ? api.POST("/v1/organization-invitations/accept", { params: { header: withKey(key) }, body: { invitationId } })
    : api.POST("/v1/organization-invitations/decline", { params: { header: withKey(key) }, body: { invitationId } })));
  const answer = (which: "accept" | "decline", text: string) => void run(which, () => { setDone(true); onAnswered(text); });
  const isBusy = pending || isDone;
  return (
    <>
      <p className="font-medium break-words">{organizationName}</p>
      <p className="mb-3 text-sm text-muted">Sent to {addressHint}{expireTime && <>, valid until <Time at={expireTime} /></>}</p>
      <ErrorNotice error={error} messages={{ AGE_NOT_ELIGIBLE: "You do not meet the age requirement of this organization." }} />
      <div className="flex flex-wrap gap-3">
        <Button disabled={isBusy} aria-label={`Join ${organizationName}`} onClick={() => answer("accept", `You are now a member of ${organizationName}.`)}>Join organization</Button>
        <Button variant="secondary" disabled={isBusy} aria-label={`Decline the invitation of ${organizationName}`} onClick={() => answer("decline", `You declined the invitation of ${organizationName}.`)}>Decline</Button>
      </div>
    </>
  );
}
