import { useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { api } from "@/auth";
import type { Schemas } from "@/lib/api/client";
import { storageOrigin } from "@/photos/config";
import { choosePhoto, files, takePhoto } from "@/photos/files";
import { ProgressBar } from "@/photos/parts";
import type { Item } from "@/photos/queue";
import { MESSAGES } from "@/photos/rules";
import { Dialog } from "@/ui/forms";
import { Button, Card, ErrorNote, Note, Text } from "@/ui/parts";
import { toast } from "@/ui/toasts";
import { useAction } from "@/ui/use-action";
import { changePicture, type Part, setPicture, UnusablePicture } from "./change-picture";
import { GroupCard } from "./group-card";

const TEXTS: Record<Part, { change: string; remove: string; title: string; saved: string; removed: string }> = {
  picturePhotoId: { change: "Change photo", remove: "Remove photo", title: "The group's photo", saved: "The group's photo is changed.", removed: "The group's photo is removed." },
  bannerPhotoId: { change: "Change banner", remove: "Remove banner", title: "The banner", saved: "The banner is changed.", removed: "The banner is removed." },
};

/** The group's photo and banner: chosen on this phone or taken now, and used at once. They do not appear in the album. */
export function GroupPictures({ group, reload }: { group: Schemas["Group"]; reload: () => Promise<void> }) {
  const { groupId } = group;
  /** For which of the two the question "choose or take" is open. */
  const [asked, setAsked] = useState<Part>();
  const [sending, setSending] = useState<Item>();
  const [isRefused, setRefused] = useState(false);
  const change = useAction(async ({ part, from }: { part: Part; from: "phone" | "camera" }) => {
    setRefused(false);
    const uris = from === "phone" ? await choosePhoto() : await takePhoto();
    if (!uris) setRefused(true);
    const uri = uris?.[0];
    if (!uri) return undefined;
    try {
      await changePicture(uri, { api, files, origin: storageOrigin, groupId, part, onChange: setSending });
    } finally {
      setSending(undefined);
    }
    return TEXTS[part].saved;
  });
  const remove = useAction(async (part: Part) => {
    await setPicture("", { api, groupId, part });
    return TEXTS[part].removed;
  });
  const isBusy = change.isPending || remove.isPending;
  const done = (text: string | undefined) => {
    if (!text) return;
    toast(text);
    void reload();
  };
  const start = (from: "phone" | "camera") => {
    const part = asked!;
    setAsked(undefined);
    void change.run({ part, from }, done);
  };
  if (!storageOrigin) return null; // Photos are not set up here.
  const error = isBusy ? undefined : change.error ?? remove.error;
  return (
    <Card>
      <View><Text kind="heading">Photo and banner</Text><Text kind="extra">Everybody in the group sees them.</Text></View>
      <View pointerEvents="none"><GroupCard group={group} onPress={() => undefined} /></View>
      {error instanceof UnusablePicture ? <Note tone="danger">{error.message}</Note>
      : <ErrorNote error={error} messages={{ ...MESSAGES, STALE_VERSION: "The group changed in the meantime. Try again.", GROUP_NOT_ACTIVE: "Pictures can be changed while the group is active." }} />}
      {isRefused && (
        <>
          <Note tone="warn">CircleUp may not use the camera. Allow it in the phone’s settings, or choose a picture that you have already.</Note>
          <Button kind="ordinary" label="Open the phone's settings" onPress={() => void Linking.openSettings()} />
        </>
      )}
      {change.isPending && sending && (
        <View style={styles.progress}>
          <Text kind="extra" accessibilityLiveRegion="polite">{sending.state === "sending" ? `Uploading, ${Math.floor(sending.progress * 100)}%` : sending.state === "added" ? "Saving" : "Preparing"}</Text>
          <ProgressBar label="New picture" value={sending.state === "added" || sending.state === "checking" ? 1 : sending.progress} />
        </View>
      )}
      {(["picturePhotoId", "bannerPhotoId"] as const).map((part) => (
        <View key={part} style={styles.buttons}>
          <Button kind="ordinary" label={TEXTS[part].change} isDisabled={isBusy} onPress={() => setAsked(part)} />
          {group[part] ? <Button kind="ordinary" label={TEXTS[part].remove} isDisabled={isBusy} onPress={() => void remove.run(part, done)} /> : null}
        </View>
      ))}
      <Dialog title={asked ? TEXTS[asked].title : ""} isOpen={asked !== undefined} onClose={() => setAsked(undefined)}>
        <Button label="Choose from this phone" icon="photos" onPress={() => start("phone")} />
        <Button kind="ordinary" label="Take a picture" onPress={() => start("camera")} />
      </Dialog>
    </Card>
  );
}

const styles = StyleSheet.create({ buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10 }, progress: { gap: 6 } });
