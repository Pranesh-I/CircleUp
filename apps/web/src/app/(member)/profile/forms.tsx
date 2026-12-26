"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { CONTACT_HINT, type ContactAddress, parseContact } from "@/lib/contact";

/** Nobody knows here whether a code arrives: that depends on a mail or SMS provider. The phone app says the same. */
const REQUESTED = "We asked for a code. If none arrives, CircleUp cannot send messages to this address at the moment. It then stays unverified.";

const valueOf = (event: FormEvent<HTMLFormElement>, name: string) => String(new FormData(event.currentTarget).get(name) ?? "").trim();

export function NameForm({ displayName }: { displayName: string }) {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const [saved, setSaved] = useState(false);
  const { run, pending, error } = useAction((api, name: string, key) => unwrap(
    api.PATCH("/v1/me", { params: { header: withKey(key) }, body: { displayName: name } }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = valueOf(event, "displayName");
    setSaved(false);
    setInvalid(name ? undefined : "Enter the name other members will see.");
    if (name) void run(name, () => { setSaved(true); router.refresh(); });
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} />
      {saved && <Notice>Your name was saved.</Notice>}
      <Field name="displayName" label="Display name" hint="Members of your groups see this." defaultValue={displayName} autoComplete="name" maxLength={100} error={invalid} />
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save name"}</Button>
    </form>
  );
}

export function ContactForm() {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const [wasAsked, setAsked] = useState(false);
  const { run, pending, error } = useAction((api, { kind, address }: ContactAddress, key) => unwrap(
    api.POST("/v1/me/contacts", { params: { header: withKey(key) }, body: { kind: kind === "email" ? "CONTACT_KIND_EMAIL" : "CONTACT_KIND_PHONE", address } }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const contact = parseContact(valueOf(event, "address"));
    setAsked(false);
    setInvalid(contact ? undefined : CONTACT_HINT);
    if (contact) void run(contact, () => { form.reset(); setAsked(true); router.refresh(); });
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} messages={{ RESOURCE_EXHAUSTED: "Wait a minute before you ask for another code. At most 5 addresses can wait for one." }} />
      {wasAsked && <Notice>{REQUESTED}</Notice>}
      <Field name="address" label="Add an email address or phone number" hint="You verify it with a code." autoComplete="off" error={invalid} />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Adding…" : "Add and ask for a code"}</Button>
    </form>
  );
}

export function VerifyContact({ contactId, address }: { contactId: string; address: string }) {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const { run, pending, error } = useAction((api, code: string, key) => unwrap(
    api.POST("/v1/me/contacts/{contactId}/confirm", { params: { path: { contactId }, header: withKey(key) }, body: { code } }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = valueOf(event, "code");
    setInvalid(code ? undefined : "Enter the code.");
    if (code) void run(code, () => router.refresh());
  }

  return (
    <form onSubmit={submit} noValidate className="mt-3 max-w-[35rem]">
      <ErrorNotice error={error} messages={{ CONTACT_NOT_VERIFIED: "The code is wrong or has expired. Check it, or add the address again for a new one." }} />
      <Field id={`code-${contactId}`} name="code" label={`Code for ${address}`} inputMode="numeric" autoComplete="one-time-code" error={invalid} />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Checking…" : "Verify"}</Button>
    </form>
  );
}
