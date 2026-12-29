"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field, HardLink, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { CONTACT_HINT, type ContactAddress, invitationText, parseContact, whatsAppHref } from "@/lib/contact";

/**
 * An email address gets its invitation from CircleUp. A phone number gets a link that the owner sends with WhatsApp:
 * CircleUp has no provider for text messages, and a new person could not verify the number either.
 */
export function InviteAddress({ groupId, groupName }: { groupId: string; groupName: string }) {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const [ready, setReady] = useState<{ phone: string; url: string }>();
  const { run, pending, error } = useAction((api, { kind, address }: ContactAddress, key) => unwrap(
    api.POST("/v1/groups/{groupId}/invitations", {
      params: { path: { groupId }, header: withKey(key) },
      body: kind === "email" ? { channel: "INVITATION_CHANNEL_EMAIL", address } : { channel: "INVITATION_CHANNEL_LINK" },
    }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem("inviteAddress") as HTMLInputElement;
    const contact = parseContact(input.value.trim());
    setSentTo(undefined);
    setReady(undefined);
    setInvalid(contact ? undefined : CONTACT_HINT);
    if (!contact) {
      input.focus();
      return;
    }
    void run(contact, ({ token }) => {
      form.reset();
      if (contact.kind === "email") setSentTo(contact.address);
      // In the fragment, so that the token is in no server's log. See components/link-token.ts.
      else setReady({ phone: contact.address, url: `${window.location.origin}/invite#${encodeURIComponent(token)}` });
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} messages={{ RESOURCE_EXHAUSTED: "Too many invitations were sent in the last 24 hours. Try again later, or create an invitation link instead." }} />
      {/* Whether the address belongs to an account is not known here, and must not be. */}
      {sentTo && <Notice>We are sending an invitation to <span className="break-all">{sentTo}</span>.</Notice>}
      {ready && (
        <Notice>
          <p className="mb-3">The invitation for <span className="break-all">{ready.phone}</span> is ready. Send it now: the link is shown only once, and admits one person.</p>
          <HardLink href={whatsAppHref(ready.phone, invitationText(groupName, ready.url))} target="_blank" rel="noreferrer">Send with WhatsApp</HardLink>
        </Notice>
      )}
      <Field
        name="inviteAddress" label="Email address or phone number" autoComplete="off" maxLength={320} error={invalid}
        hint="They do not need an account yet. An email address gets an email. For a phone number, you send the invitation yourself with WhatsApp."
      />
      <Button type="submit" disabled={pending}>{pending ? "Inviting…" : "Invite"}</Button>
    </form>
  );
}
