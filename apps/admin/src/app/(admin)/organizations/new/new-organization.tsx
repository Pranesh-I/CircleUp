"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { NAME_LENGTH, nameProblem, regionCode, regionProblem } from "@/lib/organization";
import { regionName } from "@/lib/rules";

export function NewOrganization() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [isChecked, setIsChecked] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const { run, pending, error } = useAction((api, body: { name: string; region: string }, key) => unwrap(api.POST("/v1/organizations", { params: { header: withKey(key) }, body })));
  const problems = { name: nameProblem(name), region: regionProblem(region) };

  function submit(event: FormEvent) {
    event.preventDefault();
    setIsChecked(true);
    const wrong = problems.name ? "name" : problems.region ? "region" : undefined;
    if (wrong) return document.getElementById(wrong)?.focus();
    void run({ name: name.trim(), region: regionCode(region) }, ({ organization }) => {
      setIsDone(true);
      router.push(organization ? `/organizations/${organization.organizationId}/invitations` : "/organizations");
    });
  }

  return (
    <form className="max-w-140" onSubmit={submit} noValidate>
      <Field name="name" label="Name" autoComplete="off" required maxLength={NAME_LENGTH} value={name} onChange={(event) => setName(event.target.value)} error={isChecked ? problems.name : undefined} />
      <Field
        name="region" label="Region" hint="A country code such as IN, or with a part of it such as IN-KA. It decides which rules count. It cannot be changed later." autoComplete="off" autoCapitalize="characters" required maxLength={6}
        value={region} onChange={(event) => setRegion(event.target.value)} error={isChecked ? problems.region : undefined} note={!problems.region && regionName(regionCode(region))}
      />
      <ErrorNotice error={error} />
      <Button type="submit" disabled={pending || isDone}>{pending || isDone ? "Creating" : "Create organization"}</Button>
    </form>
  );
}
