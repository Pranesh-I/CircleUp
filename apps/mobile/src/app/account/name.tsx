import { useState } from "react";
import { NAME_LENGTH, saveName } from "@/account/profile";
import { api } from "@/auth";
import { Field, Problem, Screen } from "@/expenses/parts";
import { unwrap } from "@/lib/api/client";
import { Button, Card, ErrorNote, Loading, Note } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** One's own name, with the words of the web app. */
export default function Name() {
  const { data: account, error, reload } = useData("me", async () => (await unwrap(api.GET("/v1/me"))).account);
  return (
    <Screen>
      {!account && <Problem error={error} onRetry={reload} />}
      {!account && !error && <Loading />}
      {account && <Card><Form displayName={account.displayName} /></Card>}
    </Screen>
  );
}

/** What is typed stays when the page is read again. */
function Form({ displayName }: { displayName: string }) {
  const [name, setName] = useState(displayName);
  const [problem, setProblem] = useState<string>();
  const [isSaved, setSaved] = useState(false);
  const save = useAction((wanted: string, key) => saveName(api, wanted, key));
  function submit() {
    const wanted = name.trim();
    setSaved(false);
    setProblem(wanted ? undefined : "Enter the name other members will see.");
    if (wanted) void save.run(wanted, () => { setName(wanted); setSaved(true); });
  }
  return (
    <>
      <Field
        label="Display name" hint="Members of your groups see this." autoComplete="name" maxLength={NAME_LENGTH} value={name} error={problem} editable={!save.isPending}
        onChangeText={(text) => { setSaved(false); setName(text); }}
      />
      <ErrorNote error={save.error} />
      {isSaved && <Note>Your name was saved.</Note>}
      <Button label="Save name" busyLabel="Saving" isBusy={save.isPending} onPress={submit} />
    </>
  );
}
