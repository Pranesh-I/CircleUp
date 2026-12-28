import { useRouter } from "expo-router";
import { useState } from "react";
import { api } from "@/auth";
import { check, REFUSALS, type Problems, type Registration } from "@/groups/registration";
import { unwrap, withKey } from "@/lib/api/client";
import { type ApiError, describeError } from "@/lib/api/errors";
import { Field } from "@/ui/forms";
import { Button, ErrorNote, Page, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

/** Activates the account of somebody who signed in for the first time (M2). */
export default function Register() {
  const router = useRouter();
  const [input, setInput] = useState(() => ({ displayName: "", birthday: "" }));
  const [problems, setProblems] = useState<Problems>({});
  const activate = useAction((body: Registration, key) => unwrap(api.POST("/v1/accounts", { params: { header: withKey(key) }, body })));
  const isTooYoung = (activate.error as ApiError | undefined)?.reason === "AGE_NOT_ELIGIBLE";

  function submit() {
    const { registration, problems: found } = check(input);
    setProblems(found);
    if (registration) void activate.run(registration, () => router.replace("/"));
  }
  return (
    <Page footer={<Button label="Activate my account" busyLabel="Activating" isBusy={activate.isPending} onPress={submit} />}>
      <Text>This takes a minute. You can change your name later.</Text>
      <ErrorNote error={isTooYoung ? undefined : activate.error} messages={REFUSALS} />
      <Field label="Display name" hint="Members of your groups will see this." maxLength={100} autoComplete="name" value={input.displayName} error={problems.displayName} onChangeText={(displayName) => setInput((now) => ({ ...now, displayName }))} />
      <Field
        label="Date of birth" hint="Day, month, year. Used to check that you meet the age requirement. It is never shown to anyone." placeholder="14 8 1999"
        keyboardType="numbers-and-punctuation" maxLength={10} value={input.birthday} error={problems.dateOfBirth ?? (isTooYoung ? describeError(activate.error) : undefined)} onChangeText={(birthday) => setInput((now) => ({ ...now, birthday }))}
      />
    </Page>
  );
}
