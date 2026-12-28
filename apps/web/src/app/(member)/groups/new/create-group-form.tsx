"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";

export function CreateGroupForm() {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const [created, setCreated] = useState(false);
  const { run, pending, error } = useAction((api, body: { name: string; description: string }, key) => unwrap(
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
    void run({ name: text("name"), description: text("description") }, ({ group }) => {
      setCreated(true); // Stays disabled while the next page loads.
      router.push(group ? `/groups/${group.groupId}/invitations` : "/groups");
      router.refresh(); // Home lists the groups.
    });
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} />
      <Field name="name" label="Name" maxLength={100} autoComplete="off" error={invalid} />
      <Field name="description" label="Description (optional)" maxLength={500} autoComplete="off" />
      <Button type="submit" disabled={pending || created}>{pending || created ? "Creating…" : "Create group"}</Button>
    </form>
  );
}
