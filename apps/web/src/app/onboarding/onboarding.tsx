"use client";

import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { forgetLinkToken, useLinkToken } from "@/components/link-token";
import { Button, ButtonLink, Card, Field, HardLink, PageHeader } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError, describeError } from "@/lib/api/errors";
import { loginHref } from "@/lib/return-to";

interface Registration {
  displayName: string;
  dateOfBirth: string;
  organizationInvitationToken: string;
}
type Errors = Partial<Record<keyof Registration, string>>;

/** Only what the form itself can know. Whether someone is old enough is the server's decision. */
function validate(input: Registration): Errors {
  const errors: Errors = {};
  if (!input.displayName) errors.displayName = "Enter the name other members will see.";
  if (!input.dateOfBirth) errors.dateOfBirth = "Enter your date of birth.";
  else if (input.dateOfBirth > new Date().toISOString().slice(0, 10)) errors.dateOfBirth = "Your date of birth cannot be in the future.";
  if (!input.organizationInvitationToken) errors.organizationInvitationToken = "Enter the code from your invitation.";
  return errors;
}

/** Refusals that belong to one field are shown at that field. */
function fieldOf(error: unknown): keyof Registration | undefined {
  if (!(error instanceof ApiError)) return undefined;
  if (error.reason === "AGE_NOT_ELIGIBLE") return "dateOfBirth";
  if (["INVITATION_INVALID", "INVITATION_EXPIRED", "CONTACT_NOT_VERIFIED"].includes(error.reason)) return "organizationInvitationToken";
  return undefined;
}

/** Here the refusal means that the invitation went to another address, which verifying this one would not solve. */
function describe(error: unknown): string {
  return error instanceof ApiError && error.reason === "CONTACT_NOT_VERIFIED"
    ? "This invitation was sent to a different email address or phone number. Sign in with the one it was sent to."
    : describeError(error);
}

export function Onboarding({ signedIn }: { signedIn: boolean }) {
  const linkToken = useLinkToken("organization-invitation");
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
          You need an invitation from an organization that uses CircleUp. Sign in with the email address or phone number it was sent to.
        </PageHeader>
        <HardLink href={loginHref("/onboarding")}>Sign in to continue</HardLink>
      </>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: keyof Registration) => String(form.get(name) ?? "").trim();
    const input = { displayName: text("displayName"), dateOfBirth: text("dateOfBirth"), organizationInvitationToken: text("organizationInvitationToken") };
    const found = validate(input);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      (event.currentTarget.elements.namedItem(first) as HTMLInputElement).focus();
      return;
    }
    void run(input, ({ account }) => {
      forgetLinkToken("organization-invitation");
      setWelcome(account?.displayName || input.displayName);
    });
  }

  const field = fieldOf(error);
  const errorAt = (name: keyof Registration) => errors[name] ?? (field === name ? describe(error) : undefined);
  return (
    <>
      <PageHeader title="Set up your account">This takes a minute. You can change your name later.</PageHeader>
      <Card>
        <form onSubmit={submit} noValidate className="max-w-[35rem]">
          <ErrorNotice error={field ? undefined : error} />
          <Field name="displayName" label="Display name" hint="Members of your groups will see this." autoComplete="name" maxLength={100} error={errorAt("displayName")} />
          <Field
            name="dateOfBirth" type="date" label="Date of birth" autoComplete="bday" error={errorAt("dateOfBirth")}
            hint="Used to check that you meet the age requirement. It is never shown to anyone, and you cannot see it again here."
          />
          <Field
            // Remount when the token arrives from the link, so that it becomes the initial value.
            key={linkToken ?? ""} name="organizationInvitationToken" label="Invitation code" defaultValue={linkToken ?? ""}
            hint="Filled in for you if you opened an invitation link." autoComplete="off" spellCheck={false} error={errorAt("organizationInvitationToken")}
          />
          <Button type="submit" disabled={pending}>{pending ? "Activating…" : "Activate my account"}</Button>
        </form>
      </Card>
    </>
  );
}
