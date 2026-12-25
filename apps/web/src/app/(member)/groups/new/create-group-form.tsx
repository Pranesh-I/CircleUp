"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";

export function CreateGroupForm({ organizations }: { organizations: { organizationId: string; name: string }[] }) {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const [created, setCreated] = useState(false);
  const { run, pending, error } = useAction((api, body: { name: string; description: string; organizationId: string }, key) => unwrap(
    api.POST("/v1/groups", { params: { header: withKey(key) }, body }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    setInvalid(text("name") ? undefined : "Enter a name for the group.");
    if (!text("name")) {
      (event.currentTarget.elements.namedItem("name") as HTMLInputElement).focus();
      return;
    }
    void run({ name: text("name"), description: text("description"), organizationId: text("organizationId") }, ({ group }) => {
      setCreated(true); // Stays disabled while the next page loads.
      router.push(group ? `/groups/${group.groupId}/invitations` : "/groups");
      router.refresh(); // The sidebar lists the groups.
    });
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} />
      <Field name="name" label="Name" maxLength={100} autoComplete="off" error={invalid} />
      <Field name="description" label="Description (optional)" maxLength={500} autoComplete="off" />
      {organizations.length > 0 && (
        <div className="mb-4">
          <label htmlFor="organizationId" className="mb-1 block font-medium">Organization</label>
          <p id="organization-hint" className="mb-1 text-sm text-muted">Its rules apply to the group. This cannot be changed later.</p>
          <select id="organizationId" name="organizationId" aria-describedby="organization-hint" className="min-h-11 w-full rounded-md border border-field bg-surface px-3 py-2">
            <option value="">No organization</option>
            {organizations.map((o) => <option key={o.organizationId} value={o.organizationId}>{o.name}</option>)}
          </select>
        </div>
      )}
      <Button type="submit" disabled={pending || created}>{pending || created ? "Creating…" : "Create group"}</Button>
    </form>
  );
}
