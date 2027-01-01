import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { Problem, Screen } from "@/expenses/parts";
import { formatBytes } from "@/lib/format";
import { UNKNOWN } from "@/lib/people";
import { storageOrigin } from "@/photos/config";
import { FolderBar } from "@/photos/folder-bar";
import { type AlbumFolder, loadAlbum, VIEWING } from "@/photos/load";
import { Memories } from "@/photos/memories-list";
import { MovePhotos } from "@/photos/move-photos";
import { ProgressBar } from "@/photos/parts";
import { Thumbnail } from "@/photos/thumbnail";
import { Button, Empty, Loading, Note, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

const LOOK_AGAIN_MS = 2_000;
const LOOKS = 15;

export default function Photos() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const pages = useRef(1);
  const [folderId, setFolderId] = useState<string>();
  /** What was chosen to be moved, while somebody does that. */
  const [chosen, setChosen] = useState<string[]>();
  const { data, error, reload } = useData(`${groupId} ${folderId ?? ""}`, () => loadAlbum(api, groupId, pages.current, folderId));
  const more = useAction(async () => {
    pages.current += 1;
    await reload();
  });
  // Other failures keep what is already shown.
  const isOut = (error as { reason?: string } | undefined)?.reason === "NOT_A_MEMBER";
  const album = !isOut && typeof data?.album === "object" ? data.album : undefined;

  // They stay on the screen while another folder is read.
  const [folders, setFolders] = useState<AlbumFolder[]>([]);
  if (album && album.folders !== folders) setFolders(album.folders);
  const open = folders.find((one) => one.folderId === folderId);
  const show = (next: string | undefined) => {
    pages.current = 1;
    setChosen(undefined);
    setFolderId(next);
  };
  const toggle = (photoId: string) => setChosen((before = []) => (before.includes(photoId) ? before.filter((one) => one !== photoId) : [...before, photoId]));

  // Previews are made after the upload. Look a few times for the same ones, then stop.
  const unready = album?.photos.filter((photo) => !photo.thumbnailReady).map((photo) => photo.photoId).join(" ") ?? "";
  const [looks, setLooks] = useState({ unready, count: 0 });
  const count = looks.unready === unready ? looks.count : 0;
  useEffect(() => {
    if (!unready || count >= LOOKS) return;
    const timer = setTimeout(() => {
      setLooks({ unready, count: count + 1 });
      void reload();
    }, LOOK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [unready, count, reload]);
  useEffect(() => () => { void Image.clearMemoryCache(); }, []);

  const isActive = data?.isActive === true;
  const canAdd = album && storageOrigin && isActive && album.used < album.limit;
  return (
    <Screen
      section="photos" reload={reload} endKey={album ? album.photos.at(-1)?.photoId ?? "" : undefined}
      footer={isOut || !storageOrigin || typeof data?.album === "string" || (!album && !folders.length) ? undefined : chosen ? (
        <MovePhotos groupId={groupId} folders={folders} from={open?.folderId} photoIds={chosen} onEnd={() => setChosen(undefined)} onMoved={() => void reload()} />
      ) : (
        <>
          <FolderBar
            groupId={groupId} folders={folders} open={open} canCreate={isActive} onMove={isActive && folders.length > 0 && album?.movable.length ? () => setChosen([]) : undefined}
            onOpen={show} reload={() => void reload()}
          />
          {canAdd && (
            <Button
              label={open ? `Add photos to “${open.name}”` : "Add photos"} icon="add"
              onPress={() => router.push({ pathname: "/groups/[groupId]/photos/add", params: { groupId, ...(open && { folderId: open.folderId }) } })}
            />
          )}
        </>
      )}
    >
      <Problem error={error} messages={VIEWING} onRetry={reload} />
      {!data && !error && <Loading />}
      {typeof data?.album === "string" && <Note>{VIEWING[data.album]}</Note>}
      {album && !storageOrigin && <Note>Photos are not set up in this app.</Note>}
      {album && storageOrigin ? (
        <>
          {!isActive ? <Note>Photos can be added while the group is active. The ones that are here stay visible.</Note>
          : album.used >= album.limit && <Note tone="warn">There is no space left in this group, so no photo can be added.</Note>}
          <View style={{ gap: 4 }}>
            <Text kind="extra">{`${formatBytes(album.used)} of ${formatBytes(album.limit)} used`}</Text>
            <ProgressBar label="Space used" value={album.limit ? album.used / album.limit : 1} />
          </View>
          {album.hasMore && <Button kind="ordinary" label="Show older photos" busyLabel="Loading" isBusy={more.isPending} onPress={() => void more.run(undefined)} />}
          {album.photos.length === 0 && <Empty icon="photos">{open ? "There are no photos in this folder yet." : "There are no photos yet."}</Empty>}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
            {album.photos.map((photo, i) => (
              <Thumbnail
                key={photo.photoId} place={album.photos.length - 1 - i} photo={photo} uploader={album.names[photo.uploaderAccountId] || UNKNOWN}
                isChosen={chosen?.includes(photo.photoId)} isDisabled={chosen !== undefined && !album.movable.includes(photo.photoId)}
                onOpen={() => (chosen ? toggle(photo.photoId) : router.push({ pathname: "/groups/[groupId]/photos/[photoId]", params: { groupId, photoId: photo.photoId } }))}
              />
            ))}
          </View>
          {/* At the end, because the album opens there. */}
          {!open && !chosen && <Memories groupId={groupId} />}
        </>
      ) : null}
    </Screen>
  );
}
