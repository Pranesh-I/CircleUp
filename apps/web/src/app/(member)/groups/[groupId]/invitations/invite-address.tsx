"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { CONTACT_HINT, type ContactAddress, parseContact } from "@/lib/contact";

export function InviteAddress({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const { run, pending, error } = useAction((api, { kind, address }: ContactAddress, key) => unwrap(
    api.POST("/v1/groups/{groupId}/invitations", {
      params: { path: { groupId }, header: withKey(key) },
      body: { channel: kind === "email" ? "INVITATION_CHANNEL_EMAIL" : "INVITATION_CHANNEL_PHONE", address },
    }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem("inviteAddress") as HTMLInputElement;
    const contact = parseContact(input.value.trim());
    setSentTo(undefined);
    setInvalid(contact ? undefined : CONTACT_HINT);
    if (!contact) {
      input.focus();
      return;
    }
    void run(contact, () => {
      form.reset();
      setSentTo(contact.address);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} messages={{ RESOURCE_EXHAUSTED: "Too many invitations were sent in the last 24 hours. Try again later, or create an invitation link instead." }} />
      {/* Whether the address belongs to an account is not known here, and must not be. */}
      {sentTo && <Notice>We are sending an invitation to <span className="break-all">{sentTo}</span>.</Notice>}
      <Field
        name="inviteAddress" label="Email address or phone number" autoComplete="off" maxLength={320} error={invalid}
        hint="Only a person who has verified this address in CircleUp can use the invitation. Inviting the same address again replaces the earlier invitation."
      />
      <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send invitation"}</Button>
    </form>
  );
}
