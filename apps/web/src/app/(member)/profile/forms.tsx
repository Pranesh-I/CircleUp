"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";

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
    <form onSubmit={submit} noValidate className="max-w-md">
      <ErrorNotice error={error} />
      {saved && <Notice>Your name was saved.</Notice>}
      <Field name="displayName" label="Display name" hint="Members of your groups see this." defaultValue={displayName} autoComplete="name" maxLength={100} error={invalid} />
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save name"}</Button>
    </form>
  );
}

/** Email or E.164 phone number. The code proves the rest. */
function parseContact(text: string): { kind: "CONTACT_KIND_EMAIL" | "CONTACT_KIND_PHONE"; address: string } | undefined {
  if (/^[^\s@]+@[^\s@]+$/.test(text)) return { kind: "CONTACT_KIND_EMAIL", address: text };
  const digits = text.replace(/[\s()-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(digits) ? { kind: "CONTACT_KIND_PHONE", address: digits } : undefined;
}

export function ContactForm() {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const { run, pending, error } = useAction((api, body: NonNullable<ReturnType<typeof parseContact>>, key) => unwrap(
    api.POST("/v1/me/contacts", { params: { header: withKey(key) }, body }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const contact = parseContact(valueOf(event, "address"));
    setInvalid(contact ? undefined : "Enter an email address, or a phone number with its country code, such as +91 98765 43210.");
    if (contact) void run(contact, () => { form.reset(); router.refresh(); });
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-md">
      <ErrorNotice error={error} />
      <Field name="address" label="Add an email address or phone number" hint="We send a code to it." autoComplete="off" error={invalid} />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Sending…" : "Send code"}</Button>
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
    setInvalid(code ? undefined : "Enter the code we sent.");
    if (code) void run(code, () => router.refresh());
  }

  return (
    <form onSubmit={submit} noValidate className="mt-3 max-w-md">
      <ErrorNotice error={error} />
      <Field id={`code-${contactId}`} name="code" label={`Code sent to ${address}`} inputMode="numeric" autoComplete="one-time-code" error={invalid} />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Checking…" : "Verify"}</Button>
    </form>
  );
}
