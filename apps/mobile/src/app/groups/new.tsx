import { useRouter } from "expo-router";
import { useState } from "react";
import { api } from "@/auth";
import { rememberGroups } from "@/groups/known";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { Field } from "@/ui/forms";
import { Button, ErrorNote, Page, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

export default function NewGroup() {
  const router = useRouter();
  const [input, setInput] = useState({ name: "", description: "" });
  const [problem, setProblem] = useState<string>();
  const create = useAction((body: typeof input, key) => unwrap(api.POST("/v1/groups", { params: { header: withKey(key) }, body })));
  const open = (group: Schemas["Group"]) => {
    const params = { groupId: group.groupId };
    rememberGroups([group]);
    router.replace({ pathname: "/groups/[groupId]/members", params });
    router.push({ pathname: "/groups/[groupId]/invite", params });
  };
  function submit() {
    const body = { ...input, name: input.name.trim(), description: input.description.trim() };
    setProblem(body.name ? undefined : "Enter a name for the group.");
    if (body.name) void create.run(body, ({ group }) => (group ? open(group) : router.replace("/")));
  }
  return (
    <Page footer={<Button label="Create group" busyLabel="Creating" isBusy={create.isPending} onPress={submit} />}>
      <Text>You will be its owner. Next, you can invite people.</Text>
      <ErrorNote error={create.error} />
      <Field label="Name" maxLength={100} value={input.name} error={problem} onChangeText={(name) => setInput((now) => ({ ...now, name }))} />
      <Field label="Description (optional)" maxLength={500} multiline value={input.description} onChangeText={(description) => setInput((now) => ({ ...now, description }))} />
    </Page>
  );
}
