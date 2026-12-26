"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useIsReady } from "@/components/button";
import { ErrorNotice } from "@/components/error-notice";
import { Button, ButtonLink, Card, Field, TextAreaField } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { type Colour, COLOURS } from "@/lib/colours";

const NAMES: Record<Colour, string> = { blue: "Blue", orange: "Orange", yellow: "Yellow", green: "Green", teal: "Teal", pink: "Pink", violet: "Violet", red: "Red", lime: "Lime" };

export function GroupForm({ groupId, name, description, colour, version }: { groupId: string; name: string; description: string; colour: Colour; version: string }) {
  const router = useRouter();
  const isReady = useIsReady();
  const [invalid, setInvalid] = useState<string>();
  const [isSaved, setSaved] = useState(false);
  const { run, pending, error } = useAction((api, body: Schemas["UpdateGroupBody"], key) => unwrap(
    api.PATCH("/v1/groups/{groupId}", { params: { path: { groupId }, header: withKey(key) }, body }),
  ));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field) ?? "").trim();
    setSaved(false);
    setInvalid(text("name") ? undefined : "Enter a name for the group.");
    if (!text("name")) {
      (event.currentTarget.elements.namedItem("name") as HTMLInputElement).focus();
      return;
    }
    const chosen = text("colour");
    void run({
      name: text("name"), description: text("description"), expectedVersion: version,
      // Otherwise saving a new name would also fix the colour that nobody chose.
      ...(chosen !== colour && { colour: `GROUP_COLOUR_${chosen.toUpperCase()}` as Schemas["GroupColour"] }),
    }, () => {
      setSaved(true);
      router.refresh();
    }, (failure) => {
      // Also somebody who joins changes the version. What was entered stays, and saving again uses the new one.
      if (failure instanceof ApiError && failure.reason === "STALE_VERSION") router.refresh();
    });
  }

  return (
    <form onSubmit={save} onChange={() => setSaved(false)} noValidate>
      <Card>
        <fieldset disabled={!isReady}>
          <legend className="font-display text-lg font-bold">Group colour</legend>
          <p className="mb-3 text-sm text-muted">Everybody in the group sees it on the oval and the buttons.</p>
          <div className="flex flex-wrap gap-2.5">
            {COLOURS.map((one) => (
              <label key={one} className={`pick-colour colour-${one}`}><input type="radio" name="colour" value={one} defaultChecked={one === colour} /><span aria-hidden="true" />{NAMES[one]}</label>
            ))}
          </div>
        </fieldset>
      </Card>
      <Card title="About the group">
        <Field name="name" label="Group name" defaultValue={name} maxLength={100} autoComplete="off" error={invalid} />
        <TextAreaField name="description" label="Description (optional)" defaultValue={description} rows={4} maxLength={1000} />
      </Card>
      <ErrorNotice error={error} messages={{ STALE_VERSION: "The group changed in the meantime, for example because somebody joined. Your entries are still here. Save them again." }} />
      <p role="status" className={isSaved ? "mb-4 rounded-md bg-tint px-4 py-3" : undefined}>{isSaved && "Your changes are saved."}</p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
        <ButtonLink href={`/groups/${encodeURIComponent(groupId)}`} variant="secondary">Back to members</ButtonLink>
      </div>
    </form>
  );
}
