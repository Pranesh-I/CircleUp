import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Linking, View } from "react-native";
import { api } from "@/auth";
import { Problem, Screen } from "@/expenses/parts";
import { useFormData } from "@/expenses/use-form-data";
import { formatBytes } from "@/lib/format";
import { storageOrigin } from "@/photos/config";
import { choosePhotos, files, recoverPhotos, takePhoto } from "@/photos/files";
import { loadLimits } from "@/photos/load";
import { ProgressBar } from "@/photos/parts";
import { canRemove, isRunning, type Item, PhotoQueue } from "@/photos/queue";
import { CAPTION_LENGTH, type Limits, MESSAGES } from "@/photos/rules";
import { Field } from "@/ui/forms";
import { Button, ErrorNote, Loading, Note, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

export default function AddPhotos() {
  const { groupId, folderId } = useLocalSearchParams<{ groupId: string; folderId?: string }>();
  const { data, error, reload } = useFormData(groupId, () => loadLimits(api, groupId));
  return (
    <Screen title="Add photos">
      <Problem error={error} messages={{ NOT_A_MEMBER: "You are no longer a member of this group." }} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && (!storageOrigin ? <Note>Photos are not set up in this app.</Note> : !data.isActive ? <Note>Photos can be added while the group is active.</Note>
        : <Chosen groupId={groupId} folderId={folderId} limits={data.limits} />)}
    </Screen>
  );
}

function Chosen({ groupId, folderId, limits }: { groupId: string; folderId?: string; limits: Limits }) {
  const router = useRouter();
  const [queue] = useState(() => new PhotoQueue({ api, files, groupId, folderId, origin: storageOrigin, limits }));
  const { items, isRunning: isSending } = useSyncExternalStore(queue.subscribe, queue.snapshot);
  const [isRefused, setRefused] = useState(false);
  useEffect(() => {
    queue.open();
    void recoverPhotos().then((uris) => queue.add(uris));
    return () => queue.close();
  }, [queue]);

  const choose = useAction(async () => queue.add(await choosePhotos()));
  const take = useAction(async () => {
    const taken = await takePhoto();
    setRefused(!taken);
    if (taken) await queue.add(taken);
  });
  const isPicking = choose.isPending || take.isPending;
  const waiting = items.filter((item) => item.state === "waiting").length;
  const added = items.filter((item) => item.state === "added").length;
  return (
    <>
      <Text kind="extra">{`At most ${formatBytes(limits.bytes)} each. The place where a photo was taken is removed before others can see it.`}</Text>
      <Button kind="ordinary" label="Choose photos" busyLabel="Opening" isBusy={choose.isPending} isDisabled={isPicking} onPress={() => void choose.run(undefined)} />
      <Button kind="ordinary" label="Take a photo" busyLabel="Opening" isBusy={take.isPending} isDisabled={isPicking} onPress={() => void take.run(undefined)} />
      {(choose.error !== undefined || take.error !== undefined) && <Note tone="danger">The phone could not open its photos or camera. Try again.</Note>}
      {isRefused && (
        <>
          <Note tone="warn">CircleUp may not use the camera. Allow it in the phone’s settings, or choose a photo that you have already.</Note>
          <Button kind="ordinary" label="Open the phone's settings" onPress={() => void Linking.openSettings()} />
        </>
      )}
      {items.map((item, index) => <ChosenPhoto key={item.id} item={item} name={`Photo ${index + 1}`} queue={queue} />)}
      {isSending && <Text kind="extra">Stay on this page until all photos are added. Leaving it stops the rest.</Text>}
      {(waiting > 0 || isSending) && <Button label={waiting === 1 ? "Add 1 photo" : `Add ${waiting} photos`} busyLabel="Adding" isBusy={isSending} onPress={() => void queue.start()} />}
      {added > 0 && !isSending && (
        <>
          <Note>{added === 1 ? "1 photo was added." : `${added} photos were added.`}</Note>
          <Button kind={waiting ? "ordinary" : "main"} label="Back to the photos" onPress={() => (router.canGoBack() ? router.back() : router.replace({ pathname: "/groups/[groupId]/photos", params: { groupId } }))} />
        </>
      )}
    </>
  );
}

const STATES: Record<Item["state"], string> = {
  waiting: "Not added yet", unusable: "Cannot be added", reading: "Preparing", reserving: "Preparing", sending: "Uploading", checking: "Checking the photo", failed: "Not added", added: "Added",
};

function ChosenPhoto({ item, name, queue }: { item: Item; name: string; queue: PhotoQueue }) {
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Image source={{ uri: item.uri }} cachePolicy="none" contentFit="cover" accessible={false} style={{ width: 72, height: 72, borderRadius: 6 }} />
        <View style={{ flex: 1 }}>
          <Text kind="label">{name}</Text>
          <Text kind="extra" accessibilityLiveRegion="polite">{item.state === "sending" ? `Uploading, ${Math.floor(item.progress * 100)}%` : STATES[item.state]}</Text>
        </View>
      </View>
      {item.state === "waiting" ? (
        <Field
          label={`Caption for ${name.toLowerCase()} (optional)`} placeholder="Add a caption" value={item.caption} maxLength={CAPTION_LENGTH}
          onChangeText={(text) => queue.describe(item.id, text)}
        />
      ) : item.caption.trim() !== "" && <Text>{item.caption.trim()}</Text>}
      {isRunning(item) && <ProgressBar label={`${name}: ${STATES[item.state]}`} value={item.state === "checking" ? 1 : item.progress} />}
      {item.problem && <Note tone="danger">{item.problem}</Note>}
      <ErrorNote error={item.error} messages={MESSAGES} />
      {item.state === "failed" && <Button kind="ordinary" label={`Try again: ${name.toLowerCase()}`} onPress={() => void queue.retry(item.id)} />}
      {canRemove(item) && <Button kind="ordinary" label={`${isRunning(item) ? "Cancel" : "Remove"} ${name.toLowerCase()}`} onPress={() => queue.remove(item.id)} />}
    </View>
  );
}
