"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { GroupBanner, GroupCircle } from "@/components/group-circle";
import type { PictureRef } from "@/components/group-picture";
import { toast } from "@/components/toasts";
import { Button, Notice, ProgressBar } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { STAGES, UnreadableFile, UPLOAD_MESSAGES, usePhotoUpload } from "@/components/use-photo-upload";
import { ActionKey, type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { Colour } from "@/lib/colours";
import { GROUP_PICTURE, photoProblem, UploadCancelled } from "@/lib/photo-upload";

type Part = "picturePhotoId" | "bannerPhotoId";
const TEXTS: Record<Part, { change: string; remove: string; choose: string; saved: string; removed: string }> = {
  picturePhotoId: { change: "Change photo", remove: "Remove photo", choose: "New photo of the group", saved: "The group’s photo is changed.", removed: "The group’s photo is removed." },
  bannerPhotoId: { change: "Change banner", remove: "Remove banner", choose: "New banner", saved: "The banner is changed.", removed: "The banner is removed." },
};
const READY = { tries: 15, everyMs: 1_000 };
const newKey = () => withKey(new ActionKey().for(null));

/** The small picture is made after the upload. Without it the group would show nothing for a moment. */
async function untilReady(api: ApiClient, groupId: string, photoId: string): Promise<void> {
  for (let i = 0; i < READY.tries; i += 1) {
    const isReady = await unwrap(api.POST("/v1/groups/{groupId}/photos/{photoId}/download-url", {
      params: { path: { groupId, photoId }, header: newKey() }, body: { variant: "PHOTO_VARIANT_THUMBNAIL" },
    })).then(() => true, () => false);
    if (isReady) return;
    await new Promise((resolve) => setTimeout(resolve, READY.everyMs));
  }
}

/** Only for a picture that was added here. If it fails, the picture stays without being shown. */
const discard = (api: ApiClient, groupId: string, photoId: string) => unwrap(
  api.DELETE("/v1/groups/{groupId}/photos/{photoId}", { params: { path: { groupId, photoId }, header: newKey() } }),
).then(() => undefined, () => undefined);

/** The group's photo and banner. A picture is chosen on this device and counts at once. It does not appear in the album. */
export function GroupPictures({ groupId, name, colour, version, picture, banner, added, types, maximumBytes }: {
  groupId: string; name: string; colour: Colour; version: string; picture?: PictureRef; banner?: PictureRef;
  /** Which of the two were added here, and not chosen from the album as before. Only those may be deleted. */
  added: string[]; types: string[]; maximumBytes: number;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const part = useRef<Part>("picturePhotoId");
  const [invalid, setInvalid] = useState<string>();
  const { send, cancel, stage, progress } = usePhotoUpload(groupId);
  const old = { picturePhotoId: picture?.photoId, bannerPhotoId: banner?.photoId };
  /** What the last change here answered. The next one can come before the page has been read again. */
  const changed = useRef<Schemas["Group"]>(undefined);
  const mine = useRef(new Set<string>());
  /** Without a file it removes the picture. False if it was cancelled. */
  const change = useAction(async (api, { which, file }: { which: Part; file?: File }) => {
    let photoId = "";
    if (file) {
      try {
        photoId = await send(file, GROUP_PICTURE);
      } catch (error) {
        if (error instanceof UploadCancelled) return false;
        throw error;
      }
      await untilReady(api, groupId, photoId);
    }
    const now = changed.current && Number(changed.current.version) > Number(version) ? changed.current : { version, ...old };
    try {
      changed.current = (await unwrap(api.PATCH("/v1/groups/{groupId}", { params: { path: { groupId }, header: newKey() }, body: { expectedVersion: now.version, [which]: photoId } }))).group;
    } catch (error) {
      if (photoId && error instanceof ApiError && !error.isAmbiguous) await discard(api, groupId, photoId);
      throw error;
    }
    if (photoId) mine.current.add(photoId);
    const before = now[which];
    if (before && (added.includes(before) || mine.current.has(before))) await discard(api, groupId, before);
    return true;
  });

  const start = (which: Part, file?: File) => {
    setInvalid(undefined);
    void change.run({ which, file }, (isChanged) => {
      if (isChanged) toast(file ? TEXTS[which].saved : TEXTS[which].removed);
      router.refresh();
    }, (failure) => {
      if (failure instanceof UnreadableFile) setInvalid("This file could not be read. Choose it again.");
      if (failure instanceof ApiError && failure.reason === "STALE_VERSION") router.refresh();
    });
  };
  const browse = (which: Part) => {
    part.current = which;
    input.current!.setAttribute("aria-label", TEXTS[which].choose);
    input.current!.click();
  };
  const buttons = (which: Part) => (
    <div className="flex flex-wrap gap-3">
      <Button variant="secondary" disabled={change.pending} onClick={() => browse(which)}>{TEXTS[which].change}</Button>
      {old[which] && <Button variant="secondary" disabled={change.pending} onClick={() => start(which)}>{TEXTS[which].remove}</Button>}
    </div>
  );
  return (
    <>
      {invalid ? <Notice tone="danger">{invalid}</Notice>
      : <ErrorNotice error={change.error} messages={{ ...UPLOAD_MESSAGES, STALE_VERSION: "The group changed in the meantime. Choose the picture again.", GROUP_NOT_ACTIVE: "Pictures can be changed while the group is active." }} />}
      <section aria-label="Pictures of the group" className="group-pictures mb-6">
        <GroupBanner picture={banner} />
        <GroupCircle name={name} colour={colour} picture={picture} />
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 pt-15 sm:pt-4 sm:pl-32 lg:pl-38">{buttons("picturePhotoId")}{buttons("bannerPhotoId")}</div>
        {change.pending && (
          <div className="px-4 pb-4">
            <p id="picture-stage" role="status" className="mb-1">{stage ? STAGES[stage] : "Saving…"}</p>
            <ProgressBar aria-labelledby="picture-stage" {...(stage === "sending" && { value: progress, max: 1 })} />
            {stage && stage !== "checking" && <div className="mt-3"><Button variant="secondary" onClick={cancel}>Cancel</Button></div>}
          </div>
        )}
        {/* On a phone the browser also offers the camera. */}
        <input
          ref={input} type="file" accept={types.join(",")} hidden
          onChange={({ currentTarget }) => {
            const file = currentTarget.files?.[0];
            currentTarget.value = ""; // The same file can be chosen again.
            if (!file) return;
            const problem = photoProblem(file, { types, bytes: maximumBytes });
            if (problem) setInvalid(problem);
            else start(part.current, file);
          }}
        />
      </section>
    </>
  );
}
