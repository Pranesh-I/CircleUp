"use client";

import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { useLinkToken } from "@/components/link-token";
import { Button, ButtonLink, Card, Field, HardLink, PageHeader } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError, describeError } from "@/lib/api/errors";
import { loginHref } from "@/lib/return-to";

interface Registration {
  displayName: string;
  dateOfBirth: string;
}
type Errors = Partial<Record<keyof Registration, string>>;

/** Only what the form itself can know. Whether someone is old enough is the server's decision. */
function validate(input: Registration): Errors {
  const errors: Errors = {};
  if (!input.displayName) errors.displayName = "Enter the name other members will see.";
  if (!input.dateOfBirth) errors.dateOfBirth = "Enter your date of birth.";
  else if (input.dateOfBirth > new Date().toISOString().slice(0, 10)) errors.dateOfBirth = "Your date of birth cannot be in the future.";
  return errors;
}

const isAgeRefusal = (error: unknown) => error instanceof ApiError && error.reason === "AGE_NOT_ELIGIBLE";

/** The profile, where an address is usually verified, does not exist yet. */
const MESSAGES = {
  CONTACT_NOT_VERIFIED: "Your email address is not verified yet. Sign out, sign in again and enter the code that was sent to it.",
  ALREADY_EXISTS: "There is already an account with this email address. Sign out and sign in the way you did before.",
};

export function Onboarding({ signedIn }: { signedIn: boolean }) {
  const pendingGroupInvitation = useLinkToken("group-invitation", false);
  const [errors, setErrors] = useState<Errors>({});
  const [welcome, setWelcome] = useState<string>();
  const { run, pending, error } = useAction((api, body: Registration, key) => unwrap(
    api.POST("/v1/accounts", { params: { header: withKey(key) }, body }),
  ));

  if (welcome !== undefined) {
    return (
      <>
        <PageHeader title={`Welcome, ${welcome}`}>Your account is active.</PageHeader>
        <div className="flex flex-wrap gap-3">
          {pendingGroupInvitation
            ? <ButtonLink href="/invite">Continue to your group invitation</ButtonLink>
            : <ButtonLink href="/groups">Go to your groups</ButtonLink>}
          <ButtonLink href="/profile" variant="secondary">Review your profile</ButtonLink>
        </div>
      </>
    );
  }

  if (!signedIn) {
    return (
      <>
        <PageHeader title="Set up your account">
          Sign in first. If you are new, choose “Create an account” on the next page.
        </PageHeader>
        <HardLink href={loginHref("/onboarding")}>Sign in to continue</HardLink>
      </>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: keyof Registration) => String(form.get(name) ?? "").trim();
    const input = { displayName: text("displayName"), dateOfBirth: text("dateOfBirth") };
    const found = validate(input);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      (event.currentTarget.elements.namedItem(first) as HTMLInputElement).focus();
      return;
    }
    void run(input, ({ account }) => {
      setWelcome(account?.displayName || input.displayName);
    });
  }

  const isTooYoung = isAgeRefusal(error);
  return (
    <>
      <PageHeader title="Set up your account">This takes a minute. You can change your name later.</PageHeader>
      <Card>
        <form onSubmit={submit} noValidate className="max-w-[35rem]">
          <ErrorNotice error={isTooYoung ? undefined : error} messages={MESSAGES} />
          <Field name="displayName" label="Display name" hint="Members of your groups will see this." autoComplete="name" maxLength={100} error={errors.displayName} />
          <Field
            name="dateOfBirth" type="date" label="Date of birth" autoComplete="bday" error={errors.dateOfBirth ?? (isTooYoung ? describeError(error) : undefined)}
            hint="Used to check that you meet the age requirement. It is never shown to anyone, and you cannot see it again here."
          />
          <Button type="submit" disabled={pending}>{pending ? "Activating…" : "Activate my account"}</Button>
        </form>
      </Card>
    </>
  );
}
