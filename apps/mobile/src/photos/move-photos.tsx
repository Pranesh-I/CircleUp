import { useState } from "react";
import { api } from "@/auth";
import { Select } from "@/expenses/parts";
import { unwrap, withKey } from "@/lib/api/client";
import { Button, ErrorNote, Text } from "@/ui/parts";
import { toast } from "@/ui/toasts";
import { useAction } from "@/ui/use-action";
import type { AlbumFolder } from "./load";

/** The server moves at most this many at once. */
const MOST = 100;

/** Puts the chosen photos into a folder, or takes them out of theirs. */
export function MovePhotos({ groupId, folders, from, photoIds, onEnd, onMoved }: { groupId: string; folders: AlbumFolder[]; /** The open folder. */ from?: string; photoIds: string[]; onEnd: () => void; onMoved: () => void }) {
  const targets = [...folders.filter(({ folderId }) => folderId !== from).map(({ folderId, name }) => ({ value: folderId, label: name })), { value: "", label: "No folder" }];
  const [target, setTarget] = useState(targets[0]!.value);
  const move = useAction((body: { photoIds: string[]; folderId: string }, key) => unwrap(api.POST("/v1/groups/{groupId}/photos/move", { params: { path: { groupId }, header: withKey(key) }, body })));
  return (
    <>
      <Text accessibilityLiveRegion="polite">{photoIds.length === 0 ? "Press the photos that you want to move." : photoIds.length === 1 ? "1 photo chosen." : `${photoIds.length} photos chosen.${photoIds.length > MOST ? ` At most ${MOST} can be moved at once.` : ""}`}</Text>
      <ErrorNote error={move.error} messages={{ NOT_FOUND: "A photo or the folder was deleted. Cancel and choose again.", PERMISSION_DENIED: "You can move only your own photos." }} />
      <Select label="Move to" value={target} options={targets} onChange={setTarget} />
      <Button
        label="Move" busyLabel="Moving" isBusy={move.isPending} isDisabled={photoIds.length === 0 || photoIds.length > MOST}
        onPress={() => void move.run({ photoIds, folderId: target }, () => {
          toast(photoIds.length === 1 ? "The photo was moved." : `${photoIds.length} photos were moved.`);
          onEnd();
          onMoved();
        })}
      />
      <Button kind="ordinary" label="Cancel" isDisabled={move.isPending} onPress={onEnd} />
    </>
  );
}
