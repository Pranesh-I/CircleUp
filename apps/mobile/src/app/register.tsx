import { useRouter } from "expo-router";
import { useState } from "react";
import { api } from "@/auth";
import { forgetToken, waitingToken } from "@/groups/links";
import { check, fieldOf, type Problems, type Registration } from "@/groups/registration";
import { unwrap, withKey } from "@/lib/api/client";
import { type ApiError, describeError } from "@/lib/api/errors";
import { Field } from "@/ui/forms";
import { Button, ErrorNote, Page, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

/** Activates the account of somebody who signed in for the first time (M2). */
export default function Register() {
  const router = useRouter();
  const [input, setInput] = useState(() => ({ displayName: "", birthday: "", code: waitingToken("onboarding") ?? "" }));
  const [problems, setProblems] = useState<Problems>({});
  const activate = useAction((body: Registration, key) => unwrap(api.POST("/v1/accounts", { params: { header: withKey(key) }, body })));
  const field = fieldOf((activate.error as ApiError | undefined)?.reason);
  const problemAt = (name: keyof Registration) => problems[name] ?? (field !== name ? undefined
    : (activate.error as ApiError).reason === "CONTACT_NOT_VERIFIED" ? "This invitation was sent to a different email address or phone number. Sign in with the one it was sent to."
    : describeError(activate.error));

  function submit() {
    const { registration, problems: found } = check(input);
    setProblems(found);
    if (registration) void activate.run(registration, () => { forgetToken("onboarding"); router.replace("/"); });
  }
  return (
    <Page footer={<Button label="Activate my account" busyLabel="Activating" isBusy={activate.isPending} onPress={submit} />}>
      <Text>You need an invitation from an organization that uses CircleUp. You can change your name later.</Text>
      <ErrorNote error={field ? undefined : activate.error} />
      <Field label="Display name" hint="Members of your groups will see this." maxLength={100} autoComplete="name" value={input.displayName} error={problemAt("displayName")} onChangeText={(displayName) => setInput((now) => ({ ...now, displayName }))} />
      <Field
        label="Date of birth" hint="Day, month, year. Used to check that you meet the age requirement. It is never shown to anyone." placeholder="14 8 1999"
        keyboardType="numbers-and-punctuation" maxLength={10} value={input.birthday} error={problemAt("dateOfBirth")} onChangeText={(birthday) => setInput((now) => ({ ...now, birthday }))}
      />
      <Field label="Invitation code" hint="Filled in for you if you opened an invitation link." autoCapitalize="none" autoCorrect={false} value={input.code} error={problemAt("organizationInvitationToken")} onChangeText={(code) => setInput((now) => ({ ...now, code }))} />
    </Page>
  );
}
