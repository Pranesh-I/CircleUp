"use client";

import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { useOutcome } from "@/components/outcome";
import { Button, Field, SelectField } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { type AddressKind, addressProblem, cleanAddress } from "@/lib/organization";

const NOT_SENT = "The invitation could not be sent. Try again in a moment. If it keeps failing, CircleUp cannot send messages right now.";

export function Invite({ organizationId }: { organizationId: string }) {
  const say = useOutcome();
  const [kind, setKind] = useState<AddressKind>("EMAIL");
  const [address, setAddress] = useState("");
  const [isChecked, setIsChecked] = useState(false);
  const { run, pending, error } = useAction((api, body: { kind: `CONTACT_KIND_${AddressKind}`; address: string }, key) =>
    unwrap(api.POST("/v1/organizations/{organizationId}/invitations", { params: { path: { organizationId }, header: withKey(key) }, body })));
  const problem = addressProblem(kind, address);

  function submit(event: FormEvent) {
    event.preventDefault();
    setIsChecked(true);
    if (problem) return document.getElementById("address")?.focus();
    const to = cleanAddress(kind, address);
    void run({ kind: `CONTACT_KIND_${kind}`, address: to }, ({ expireTime }) => {
      setAddress("");
      setIsChecked(false);
      say(`The invitation to ${to} was sent. It is valid until ${formatTime(expireTime)}.`);
    });
  }

  return (
    <form className="max-w-140" onSubmit={submit} noValidate>
      <SelectField name="kind" label="Send it by" value={kind} onChange={(event) => { setKind(event.target.value as AddressKind); setIsChecked(false); }}>
        <option value="EMAIL">Email</option>
        <option value="PHONE">Text message</option>
      </SelectField>
      <Field
        name="address" type={kind === "EMAIL" ? "email" : "tel"} label={kind === "EMAIL" ? "Email address" : "Phone number"} hint="They must sign in with this address. A new invitation replaces an earlier one to the same address."
        autoComplete="off" required maxLength={320} value={address} onChange={(event) => setAddress(event.target.value)} error={isChecked ? problem : undefined}
      />
      <ErrorNotice error={error} messages={{ UNAVAILABLE: NOT_SENT }} />
      <Button type="submit" disabled={pending} isWorking={pending}>{pending ? "Sending" : "Send invitation"}</Button>
    </form>
  );
}
