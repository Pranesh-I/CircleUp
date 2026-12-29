"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { toast } from "@/components/toasts";
import { Button, SelectField } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import type { AlbumFolder } from "./folders";

/** Puts the chosen photos into a folder, or takes them out of theirs. */
export function MovePhotos({ groupId, folders, from, photoIds, onEnd }: { groupId: string; folders: AlbumFolder[]; /** The open folder. */ from?: string; photoIds: string[]; onEnd: () => void }) {
  const router = useRouter();
  const targets = folders.filter(({ folderId }) => folderId !== from);
  const [target, setTarget] = useState(targets[0]?.folderId ?? "");
  const { run, pending, error } = useAction((api, body: { photoIds: string[]; folderId: string }, key) => unwrap(
    api.POST("/v1/groups/{groupId}/photos/move", { params: { path: { groupId }, header: withKey(key) }, body }),
  ));
  return (
    <div role="group" aria-label="Move photos" className="mb-3 rounded-md bg-tint p-3">
      <ErrorNotice error={error} messages={{ NOT_FOUND: "A photo or the folder was deleted. Reload the page and choose again.", PERMISSION_DENIED: "You can move only your own photos." }} />
      <p role="status" className="mb-2">{photoIds.length === 0 ? "Choose the photos to move." : photoIds.length === 1 ? "1 photo chosen." : `${photoIds.length} photos chosen.`}</p>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField name="target" label="Move to" value={target} onChange={(event) => setTarget(event.target.value)}>
          {targets.map(({ folderId, name }) => <option key={folderId} value={folderId}>{name}</option>)}
          <option value="">No folder</option>
        </SelectField>
        <div className="mb-4 flex gap-3">
          <Button
            disabled={pending || photoIds.length === 0}
            onClick={() => void run({ photoIds, folderId: target }, () => {
              toast(photoIds.length === 1 ? "The photo was moved." : `${photoIds.length} photos were moved.`);
              onEnd();
              router.refresh();
            })}
          >
            {pending ? "Moving…" : "Move"}
          </Button>
          <Button variant="secondary" disabled={pending} onClick={onEnd}>Cancel</Button>
        </div>
      </div>
    </div>
  );
}
