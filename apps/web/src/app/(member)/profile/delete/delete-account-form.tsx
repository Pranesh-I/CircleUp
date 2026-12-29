"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { noteAccountDeleted } from "@/components/account-deleted";
import { endSession } from "@/components/end-session";
import { ErrorNotice } from "@/components/error-notice";
import { useCsrfToken } from "@/components/session";
import { Button, ButtonLink, Field, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

const WORD = "DELETE";

export function DeleteAccountForm() {
  const router = useRouter();
  const csrfToken = useCsrfToken();
  const [invalid, setInvalid] = useState<string>();
  /** Deleted, but this browser still has a session. */
  const [deleted, setDeleted] = useState<"leaving" | "signed-in">();
  const { run, pending, error } = useAction((api, _: null, key) => unwrap(api.DELETE("/v1/me", { params: { header: withKey(key) } })));

  async function leave() {
    setDeleted("leaving");
    try {
      const next = await endSession(csrfToken);
      noteAccountDeleted();
      window.location.assign(next); // A full load also drops everything cached in memory.
    } catch {
      setDeleted("signed-in");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const isConfirmed = String(new FormData(event.currentTarget).get("confirmation") ?? "").trim() === WORD;
    setInvalid(isConfirmed ? undefined : `Type ${WORD} in capital letters.`);
    if (!isConfirmed) return;
    void run(null, () => void leave(), (failure) => {
      // An earlier attempt whose answer got lost has worked, or somebody suspended the account.
      if (failure instanceof ApiError && failure.reason === "ACCOUNT_NOT_ACTIVE") router.push("/account-unavailable");
    });
  }

  if (deleted === "signed-in") {
    return (
      <>
        <Notice tone="danger">Your account is deleted, but we could not sign you out in this browser.</Notice>
        <Button onClick={() => void leave()}>Sign out</Button>
      </>
    );
  }
  const isBusy = pending || deleted === "leaving";
  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} />
      <Field name="confirmation" label={`Type ${WORD} to confirm`} autoComplete="off" autoCapitalize="characters" spellCheck={false} error={invalid} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="danger" disabled={isBusy}>{isBusy ? "Deleting…" : "Delete my account"}</Button>
        <ButtonLink href="/profile" variant="secondary">Cancel</ButtonLink>
      </div>
    </form>
  );
}
