import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { api } from "@/auth";
import { checkPoll, MOST_OPTIONS, OPTION_LENGTH, QUESTION_LENGTH } from "@/events/polls";
import { Field, Screen } from "@/expenses/parts";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { Button, ErrorNote } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

export default function NewPoll() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [problems, setProblems] = useState<{ question?: string; options?: string }>({});
  const [isSaved, setSaved] = useState(false);
  const ask = useAction((body: Schemas["CreatePollBody"], key) => unwrap(api.POST("/v1/groups/{groupId}/polls", { params: { path: { groupId }, header: withKey(key) }, body })));
  const submit = () => {
    const found = checkPoll(question, options);
    setProblems(found.problems);
    // Stays busy while the list opens. dismissTo also works for somebody who came here from the chat.
    if (found.body) void ask.run(found.body, () => { setSaved(true); router.dismissTo({ pathname: "/groups/[groupId]/events/polls", params: { groupId } }); });
  };
  return (
    <Screen>
      <Field label="Question" placeholder="Where do we go on Sunday?" maxLength={QUESTION_LENGTH} value={question} onChangeText={setQuestion} error={problems.question} />
      {options.map((text, i) => (
        <Field
          key={i} label={`Option ${i + 1}`} maxLength={OPTION_LENGTH} value={text} error={i === 0 ? problems.options : undefined}
          onChangeText={(next) => setOptions((before) => before.map((one, at) => (at === i ? next : one)))}
        />
      ))}
      {options.length < MOST_OPTIONS && <Button kind="ordinary" icon="add" label="Add an option" onPress={() => setOptions([...options, ""])} />}
      <ErrorNote error={ask.error} />
      <Button label="Ask the group" busyLabel="Asking" isBusy={ask.isPending || isSaved} onPress={submit} />
    </Screen>
  );
}
