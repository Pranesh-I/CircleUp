"use client";

import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { useOutcome } from "@/components/outcome";
import { Button, Field } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { NAME_LENGTH, nameProblem } from "@/lib/organization";

export function Rename({ organizationId, name: current }: { organizationId: string; name: string }) {
  const say = useOutcome();
  const [name, setName] = useState(current);
  const { run, pending, error } = useAction((api, text: string, key) => unwrap(api.PATCH("/v1/organizations/{organizationId}", { params: { path: { organizationId }, header: withKey(key) }, body: { name: text } })));
  const problem = nameProblem(name);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem) return document.getElementById("name")?.focus();
    void run(name.trim(), () => say(`The organization is now called ${name.trim()}.`));
  }

  return (
    <form className="max-w-140" onSubmit={submit} noValidate>
      <Field name="name" label="Name of the organization" hint="Members and invited people see it." autoComplete="off" required maxLength={NAME_LENGTH} value={name} onChange={(event) => setName(event.target.value)} error={problem} />
      <ErrorNotice error={error} />
      <Button type="submit" variant="secondary" disabled={pending || name.trim() === current} isWorking={pending}>{pending ? "Saving" : "Save name"}</Button>
    </form>
  );
}
