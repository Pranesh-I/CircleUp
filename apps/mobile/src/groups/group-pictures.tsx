import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { api } from "@/auth";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { storageOrigin } from "@/photos/config";
import { Dialog } from "@/ui/forms";
import { Button, Card, ErrorNote, Loading, Note, Text } from "@/ui/parts";
import { useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";
import { GroupCard } from "./group-card";
import { GroupPicture } from "./group-picture";

type Part = "picturePhotoId" | "bannerPhotoId";
const TEXTS: Record<Part, { change: string; remove: string; title: string; saved: string }> = {
  picturePhotoId: { change: "Change photo", remove: "Remove photo", title: "Choose the group's photo", saved: "The group's photo is changed." },
  bannerPhotoId: { change: "Change banner", remove: "Remove banner", title: "Choose the banner", saved: "The banner is changed." },
};

/** Both are photos of the group's album. A choice counts at once. */
export function GroupPictures({ group, reload }: { group: Schemas["Group"]; reload: () => Promise<void> }) {
  const { groupId } = group;
  const router = useRouter();
  const colours = useColours();
  const [part, setPart] = useState<Part>();
  const [saved, setSaved] = useState<string>();
  const album = useData(groupId, async () => (await unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { path: { groupId }, query: { pageSize: 24 } } }))).photos.filter((photo) => photo.thumbnailReady));
  const save = useAction((body: Schemas["UpdateGroupBody"], key) => unwrap(api.PATCH("/v1/groups/{groupId}", { params: { path: { groupId }, header: withKey(key) }, body })).catch(async (failure: unknown) => {
    if (failure instanceof ApiError && failure.reason === "STALE_VERSION") await reload();
    throw failure;
  }));
  const choose = (which: Part, photoId: string) => {
    setSaved(undefined);
    void save.run({ expectedVersion: group.version, [which]: photoId }, () => {
      setPart(undefined);
      setSaved(TEXTS[which].saved);
      void reload();
    });
  };
  if (!storageOrigin) return null; // Photos are not set up here.
  const problem = <ErrorNote error={save.error} messages={{ STALE_VERSION: "The group changed in the meantime. Choose again." }} />;
  return (
    <Card>
      <View><Text kind="heading">Photo and banner</Text><Text kind="extra">Everybody in the group sees them.</Text></View>
      <View pointerEvents="none"><GroupCard group={group} onPress={() => undefined} /></View>
      {!part && problem}
      {saved && <Note>{saved}</Note>}
      {(["picturePhotoId", "bannerPhotoId"] as const).map((which) => (
        <View key={which} style={styles.buttons}>
          <Button kind="ordinary" label={TEXTS[which].change} isDisabled={save.isPending} onPress={() => { setSaved(undefined); setPart(which); }} />
          {group[which] ? <Button kind="ordinary" label={TEXTS[which].remove} isDisabled={save.isPending} onPress={() => choose(which, "")} /> : null}
        </View>
      ))}
      <Dialog title={part ? TEXTS[part].title : ""} isOpen={part !== undefined} isBusy={save.isPending} onClose={() => setPart(undefined)}>
        {problem}
        <ErrorNote error={album.error} messages={{ FEATURE_DISABLED: "Photos are switched off for this group.", GROUP_NOT_ACTIVE: "Photos can be chosen when the group is active." }} />
        {!album.data && album.error === undefined && <Loading />}
        {album.data && <Text>{album.data.length ? "These are the newest photos of this group. To use another picture, add it to Photos first." : "This group has no photos yet. Add one to Photos first."}</Text>}
        <View style={styles.grid}>
          {part && album.data?.map(({ photoId, caption }, i) => (
            <Pressable
              key={photoId} accessibilityRole="button" accessibilityLabel={`Use: ${caption || `Photo ${i + 1}`}`} disabled={save.isPending} onPress={() => choose(part, photoId)}
              style={({ pressed }) => [styles.photo, { borderColor: colours.field, backgroundColor: colours.tint }, pressed && { opacity: 0.7 }]}
            >
              <GroupPicture groupId={groupId} photoId={photoId} />
            </Pressable>
          ))}
        </View>
        {album.data && <Button kind="ordinary" label="Add photos" isDisabled={save.isPending} onPress={() => { setPart(undefined); router.push({ pathname: "/groups/[groupId]/photos/add", params: { groupId } }); }} />}
      </Dialog>
    </Card>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photo: { width: "30%", flexGrow: 1, maxWidth: "32%", aspectRatio: 1, borderWidth: 1, borderRadius: 10, overflow: "hidden" },
});
