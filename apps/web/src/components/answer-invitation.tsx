"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { ErrorNotice } from "./error-notice";
import { Button, ButtonLink } from "./ui";
import { useAction } from "./use-action";

/** Exactly one of the two, as the contract requires. */
export type Credential = { token: string } | { invitationId: string };

/** Accept or decline. The group's rules are checked when accepting, so a refusal can still come here. */
export function AnswerInvitation({ credential, groupName, onAnswered }: {
  credential: Credential;
  groupName: string;
  onAnswered?: (answer: "accepted" | "declined") => void;
}) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const accept = useAction((api, body: Credential, key) => unwrap(api.POST("/v1/invitations/accept", { params: { header: withKey(key) }, body })));
  const decline = useAction((api, body: Credential, key) => unwrap(api.POST("/v1/invitations/decline", { params: { header: withKey(key) }, body })));
  const busy = accept.pending || decline.pending || joining;
  // The latest attempt decides what is shown.
  const [last, setLast] = useState<"accept" | "decline">("accept");
  const error = last === "accept" ? accept.error : decline.error;

  return (
    <div>
      <ErrorNotice error={error} />
      {error instanceof ApiError && error.reason === "CONTACT_NOT_VERIFIED" && (
        <p className="mb-4"><ButtonLink href="/profile" variant="secondary">Verify in your profile</ButtonLink></p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={busy} aria-label={`Join ${groupName}`}
          onClick={() => {
            setLast("accept");
            void accept.run(credential, ({ group }) => {
              setJoining(true);
              onAnswered?.("accepted");
              router.push(group ? `/groups/${group.groupId}` : "/groups");
              router.refresh(); // The sidebar lists the groups.
            });
          }}
        >
          {accept.pending || joining ? "Joining…" : "Join group"}
        </Button>
        <Button
          variant="secondary" disabled={busy} aria-label={`Decline the invitation to ${groupName}`}
          onClick={() => {
            setLast("decline");
            void decline.run(credential, () => {
              onAnswered?.("declined");
              router.refresh();
            });
          }}
        >
          {decline.pending ? "Declining…" : "Decline"}
        </Button>
      </div>
    </div>
  );
}
