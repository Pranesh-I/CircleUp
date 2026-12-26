import { useState } from "react";
import { Pressable, View } from "react-native";
import { api } from "@/auth";
import { GroupStatus, useGroupFrame } from "@/groups/frame";
import { GroupPictures } from "@/groups/group-pictures";
import { changeOf, draftOf, type SettingsDraft } from "@/groups/settings";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { type ColourName, colourNames, groupColours } from "@/ui/colours";
import { Field } from "@/ui/forms";
import { Button, Card, ErrorNote, Loading, Note, Page, Text } from "@/ui/parts";
import { useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";

/** Pictures, name, description and colour. Group checks again that only the owner changes them. */
export default function GroupSettings() {
  const { group, me, error, reload } = useGroupFrame()!;
  if (!group || !me) return <Page><ErrorNote error={error} />{error === undefined && <Loading />}</Page>;
  if (group.ownerAccountId !== me) return <Page><Note>Only the owner of the group can change its settings.</Note></Page>;
  if (["GROUP_STATUS_SUSPENDED", "GROUP_STATUS_CLOSED"].includes(group.status)) return <Page><GroupStatus /></Page>;
  return <Form group={group} reload={reload} />;
}

function Form({ group, reload }: { group: Schemas["Group"]; reload: () => Promise<void> }) {
  const [before, setBefore] = useState(() => draftOf(group));
  const [draft, setDraft] = useState(before);
  const [problem, setProblem] = useState<string>();
  const [isSaved, setSaved] = useState(false);
  const save = useAction((body: Schemas["UpdateGroupBody"], key) => unwrap(
    api.PATCH("/v1/groups/{groupId}", { params: { path: { groupId: group.groupId }, header: withKey(key) }, body }),
  ).catch(async (failure: unknown) => {
    // Also somebody who joins changes the version. What was entered stays, and saving again uses the new one.
    if (failure instanceof ApiError && failure.reason === "STALE_VERSION") await reload();
    throw failure;
  }));
  const change = (part: Partial<SettingsDraft>) => { setSaved(false); setDraft((now) => ({ ...now, ...part })); };
  const wanted = changeOf(draft, before);

  function submit() {
    setProblem(draft.name.trim() ? undefined : "Enter a name for the group.");
    if (!draft.name.trim()) return;
    void save.run({ ...wanted, expectedVersion: group.version }, ({ group: saved }) => {
      if (saved) { setBefore(draftOf(saved)); setDraft(draftOf(saved)); }
      setSaved(true);
      void reload();
    });
  }
  return (
    <Page footer={<>
      <ErrorNote error={save.error} messages={{ STALE_VERSION: "The group changed in the meantime, for example because somebody joined. Your entries are still here. Save them again." }} />
      {isSaved && <Note>Your changes are saved.</Note>}
      <Button label="Save changes" busyLabel="Saving" isBusy={save.isPending} isDisabled={Object.keys(wanted).length === 0} onPress={submit} />
    </>}>
      <GroupPictures group={group} reload={reload} />
      <Card>
        <View><Text kind="heading">Group colour</Text><Text kind="extra">Everybody in the group sees it.</Text></View>
        <View accessibilityRole="radiogroup" accessibilityLabel="Group colour" style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {colourNames.map((name) => <ColourChoice key={name} name={name} isChosen={name === draft.colour} onChoose={() => change({ colour: name })} />)}
        </View>
      </Card>
      <Card>
        <Text kind="heading">About the group</Text>
        <Field label="Group name" maxLength={100} value={draft.name} error={problem} onChangeText={(name) => change({ name })} />
        <Field label="Description (optional)" maxLength={1000} multiline value={draft.description} onChangeText={(description) => change({ description })} />
      </Card>
    </Page>
  );
}

function ColourChoice({ name, isChosen, onChoose }: { name: ColourName; isChosen: boolean; onChoose: () => void }) {
  const colours = useColours();
  const label = name[0]!.toUpperCase() + name.slice(1);
  return (
    <Pressable
      accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: isChosen }} onPress={onChoose}
      style={{ width: 86, alignItems: "center", gap: 6, borderRadius: 14, borderWidth: 3, borderColor: isChosen ? colours.ink : colours.surface, paddingVertical: 8 }}
    >
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: groupColours[name].main }} />
      <Text kind="label">{label}</Text>
    </Pressable>
  );
}
