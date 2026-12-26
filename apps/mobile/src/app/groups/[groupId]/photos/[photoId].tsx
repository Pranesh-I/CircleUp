import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api } from "@/auth";
import { ConfirmAction, Problem, Screen } from "@/expenses/parts";
import { ReportButton } from "@/groups/report-button";
import type { Schemas } from "@/lib/api/client";
import { formatBytes, formatTime } from "@/lib/format";
import { storageOrigin } from "@/photos/config";
import { savePhoto } from "@/photos/files";
import { FilmStrip } from "@/photos/film-strip";
import { deletePhoto, describePhoto, fileName, loadAlbum, loadPhoto, photoLink, VIEWING } from "@/photos/load";
import { useSignedImage } from "@/photos/use-signed-image";
import { Bone } from "@/ui/motion";
import { Button, ErrorNote, Loading, Note, Text } from "@/ui/parts";
import { toast } from "@/ui/toasts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

const MESSAGES = {
  ...VIEWING, NOT_FOUND: "This photo was deleted, or you can no longer see it.",
  DOWNLOAD_FAILED: "The download did not finish. Check your connection and try again.",
  PHONE_FULL: "There is not enough space left on this phone. Make some room and try again.",
  NOT_SAVED: "The photo was loaded, but this phone did not save it. Try again.",
};

export default function Photo() {
  const { groupId, photoId } = useLocalSearchParams<{ groupId: string; photoId: string }>();
  const router = useRouter();
  const { data, error, reload } = useData(`${groupId} ${photoId}`, () => loadPhoto(api, groupId, photoId));
  const others = useData(`${groupId} album`, () => loadAlbum(api, groupId, 1)).data;
  const album = typeof others?.album === "object" ? others.album : undefined;
  // Other failures keep what is already shown.
  const isGone = ["NOT_A_MEMBER", "NOT_FOUND"].includes((error as { reason?: string } | undefined)?.reason ?? "");
  return (
    <Screen title="Photo" reload={reload}>
      <Problem error={error} messages={MESSAGES} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && !isGone && (
        <>
          <Text kind="heading">{describePhoto(data.photo, data.uploader)}</Text>
          <Text kind="extra">{`${data.uploader}, ${formatTime(data.photo.createTime)}. ${data.photo.width} × ${data.photo.height} pixels, ${formatBytes(Number(data.photo.byteSize))}`}</Text>
          {storageOrigin ? <><Large key={photoId} photo={data.photo} label={describePhoto(data.photo, data.uploader)} />
            {album && album.photos.length > 1 && <FilmStrip photos={album.photos} names={album.names} current={photoId} onChoose={(next) => router.setParams({ photoId: next })} />}
            <Download photo={data.photo} /></> : <Note>Photos are not set up in this app.</Note>}
          {data.canDelete && (
            <ConfirmAction
              isHeld label="Delete photo" title="Delete this photo?" confirm="Delete" confirming="Deleting"
              messages={{ ...MESSAGES, PERMISSION_DENIED: "Only the person who added this photo or the group’s owner can delete it." }}
              perform={(key) => deletePhoto(api, groupId, photoId, key)} onRefused={() => void reload()}
              onDone={() => (router.canGoBack() ? router.back() : router.replace({ pathname: "/groups/[groupId]/photos", params: { groupId } }))}
            >
              It disappears for everybody in the group, and its space becomes free. Copies that somebody has downloaded stay. This cannot be undone.
            </ConfirmAction>
          )}
          {!data.isMine && <ReportButton title="Report this photo" subject="PHOTO" subjectId={photoId} groupId={groupId} />}
        </>
      )}
    </Screen>
  );
}

function Large({ photo, label }: { photo: Schemas["Photo"]; label: string }) {
  const { source, error, hasFailed, onLoad, onError, retry } = useSignedImage(photo.groupId, photo.photoId, "PHOTO_VARIANT_ORIGINAL");
  if (hasFailed) {
    return (
      <>
        {error !== undefined ? <ErrorNote error={error} messages={MESSAGES} /> : <Note tone="danger">The photo could not be loaded. Check your connection and try again.</Note>}
        <Button kind="ordinary" label="Try again" onPress={retry} />
      </>
    );
  }
  if (!source) return <Bone style={{ width: "100%", height: undefined, aspectRatio: photo.width && photo.height ? photo.width / photo.height : 1, borderRadius: 14 }} />;
  return (
    <Image
      source={source} cachePolicy="none" contentFit="contain" accessible accessibilityRole="image" accessibilityLabel={label} onLoad={onLoad} onError={onError}
      style={{ width: "100%", aspectRatio: photo.width && photo.height ? photo.width / photo.height : 1, borderRadius: 14 }}
    />
  );
}

function Download({ photo }: { photo: Schemas["Photo"] }) {
  const name = fileName(photo);
  const link = useAction((_: null, key) => photoLink(api, storageOrigin, { groupId: photo.groupId, photoId: photo.photoId, variant: "PHOTO_VARIANT_ORIGINAL" }, key));
  const save = useAction((url: string) => savePhoto(url, name!, photo.contentType, Number(photo.byteSize)));
  const isBusy = link.isPending || save.isPending;
  if (!name) return <Note>This app cannot save this kind of picture.</Note>;
  return (
    <>
      {!isBusy && <ErrorNote error={link.error ?? save.error} messages={MESSAGES} />}
      <Button
        label="Download" busyLabel="Downloading" isBusy={isBusy}
        onPress={() => {
          void link.run(null, (url) => void save.run(url, (isSaved) => { if (isSaved) toast("The photo was saved on this phone."); }));
        }}
      />
    </>
  );
}
