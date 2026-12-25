"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { formatTime } from "@/lib/format";

export function InvitationLink({ groupId }: { groupId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState<{ url: string; expires?: string }>();
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const { run, pending, error } = useAction((api, id: string, key) => unwrap(
    api.POST("/v1/groups/{groupId}/invitations", { params: { path: { groupId: id }, header: withKey(key) }, body: { channel: "INVITATION_CHANNEL_LINK" } }),
  ));

  function create() {
    void run(groupId, ({ invitation, token }) => {
      // In the fragment, so that the token is in no server's log. See components/link-token.ts.
      setLink({ url: `${window.location.origin}/invite#${encodeURIComponent(token)}`, expires: invitation?.expireTime });
      setCopy("idle");
      router.refresh();
    });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link!.url);
      setCopy("copied");
    } catch {
      input.current?.select();
      setCopy("failed");
    }
  }

  return (
    <>
      <ErrorNotice error={error} />
      {link ? (
        <>
          <label htmlFor="invitation-link" className="mb-1 block font-medium">Send this link to the person you want to invite</label>
          <p id="invitation-link-hint" className="mb-2 text-sm text-muted">
            Copy it now: it is shown only once. It admits one person, whoever uses it first, until {formatTime(link.expires)}.
          </p>
          <div className="mb-3 flex flex-wrap gap-3">
            <input
              ref={input} id="invitation-link" aria-describedby="invitation-link-hint" readOnly value={link.url}
              onFocus={(event) => event.currentTarget.select()}
              className="min-h-11 min-w-0 flex-1 basis-64 rounded-md border border-field bg-surface px-3 py-2"
            />
            <Button onClick={copyLink}>Copy link</Button>
          </div>
          <p role="status" className="mb-3 text-sm">
            {copy === "copied" && "Copied."}
            {copy === "failed" && "Your browser did not allow copying. The link is selected, so copy it yourself."}
          </p>
          <Button variant="secondary" onClick={create} disabled={pending}>{pending ? "Creating…" : "Create another link"}</Button>
        </>
      ) : (
        <>
          <p className="mb-4 text-muted">Create a link and send it yourself, for example in a chat.</p>
          <Button onClick={create} disabled={pending}>{pending ? "Creating…" : "Create invitation link"}</Button>
        </>
      )}
    </>
  );
}

export function WithdrawInvitation({ groupId, invitationId, label }: { groupId: string; invitationId: string; label: string }) {
  const router = useRouter();
  const { run, pending, error } = useAction((api, id: string, key) => unwrap(
    api.DELETE("/v1/groups/{groupId}/invitations/{invitationId}", { params: { path: { groupId, invitationId: id }, header: withKey(key) } }),
  ));
  return (
    <div>
      <ErrorNotice error={error} />
      <Button variant="danger" aria-label={`Withdraw: ${label}`} disabled={pending} onClick={() => run(invitationId, () => router.refresh())}>
        {pending ? "Withdrawing…" : "Withdraw"}
      </Button>
    </div>
  );
}
