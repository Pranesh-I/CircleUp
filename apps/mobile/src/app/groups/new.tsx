import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { api } from "@/auth";
import { rememberGroups } from "@/groups/known";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { Field } from "@/ui/forms";
import { Button, ErrorNote, Page, Text } from "@/ui/parts";
import { useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function NewGroup() {
  const router = useRouter();
  const colours = useColours();
  const [input, setInput] = useState({ name: "", description: "", organizationId: "" });
  const [problem, setProblem] = useState<string>();
  const { data, error } = useData("my-organizations", async () => {
    const [me, list] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/organizations"))]);
    // Platform administrators see every organization, but may create groups only in their own.
    const mine = new Set(me.account?.organizations.map((one) => one.organizationId));
    return list.organizations.filter((one) => mine.has(one.organizationId));
  });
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
    <Page footer={<Button label="Create group" busyLabel="Creating" isBusy={create.isPending} isDisabled={!data} onPress={submit} />}>
      <Text>You will be its owner. Next, you can invite people.</Text>
      <ErrorNote error={create.error ?? error} />
      <Field label="Name" maxLength={100} value={input.name} error={problem} onChangeText={(name) => setInput((now) => ({ ...now, name }))} />
      <Field label="Description (optional)" maxLength={500} multiline value={input.description} onChangeText={(description) => setInput((now) => ({ ...now, description }))} />
      {!!data?.length && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Organization" style={{ gap: 4 }}>
          <Text kind="label">Organization</Text>
          <Text kind="extra">Its rules apply to the group. This cannot be changed later.</Text>
          {[{ organizationId: "", name: "No organization" }, ...data].map(({ organizationId, name }) => {
            const isChosen = input.organizationId === organizationId;
            return (
              <Pressable
                key={organizationId} accessibilityRole="radio" accessibilityState={{ checked: isChosen }} onPress={() => setInput((now) => ({ ...now, organizationId }))}
                style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderColor: colours.line }}
              >
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: isChosen ? 7 : 1, borderColor: isChosen ? colours.accent : colours.field }} />
                <Text kind="label" style={{ flex: 1 }}>{name}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </Page>
  );
}
