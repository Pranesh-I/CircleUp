"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useIsReady } from "@/components/button";
import { ErrorNotice } from "@/components/error-notice";
import { GroupBanner, GroupCircle } from "@/components/group-circle";
import { GroupPicture, type PictureRef } from "@/components/group-picture";
import Link from "@/components/link";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { Colour } from "@/lib/colours";

type Part = "picturePhotoId" | "bannerPhotoId";
const TEXTS: Record<Part, { change: string; remove: string; title: string; saved: string }> = {
  picturePhotoId: { change: "Change photo", remove: "Remove photo", title: "Choose the group’s photo", saved: "The group’s photo is changed." },
  bannerPhotoId: { change: "Change banner", remove: "Remove banner", title: "Choose the banner", saved: "The banner is changed." },
};

/** Both are photos of the group's album. A choice counts at once. */
export function GroupPictures({ groupId, name, colour, version, picture, banner, photos }: {
  groupId: string; name: string; colour: Colour; version: string; picture?: PictureRef; banner?: PictureRef; photos: { photoId: string; label: string }[];
}) {
  const router = useRouter();
  const isReady = useIsReady();
  const dialog = useRef<HTMLDialogElement>(null);
  const [part, setPart] = useState<Part>("picturePhotoId");
  const [saved, setSaved] = useState("");
  const { run, pending, error } = useAction((api, body: { expectedVersion: string } & Partial<Record<Part, string>>, key) => unwrap(
    api.PATCH("/v1/groups/{groupId}", { params: { path: { groupId }, header: withKey(key) }, body }),
  ));
  const choose = (which: Part, photoId: string) => {
    setSaved("");
    void run({ expectedVersion: version, [which]: photoId }, () => {
      dialog.current?.close();
      setSaved(TEXTS[which].saved);
      router.refresh();
    }, (failure) => { if (failure instanceof ApiError && failure.reason === "STALE_VERSION") router.refresh(); });
  };
  const problem = <ErrorNotice error={error} messages={{ STALE_VERSION: "The group changed in the meantime. Choose again." }} />;
  const buttons = (which: Part, isSet: boolean) => (
    <div className="flex flex-wrap gap-3">
      <Button variant="secondary" aria-haspopup="dialog" disabled={pending} onClick={() => { setPart(which); dialog.current?.showModal(); }}>{TEXTS[which].change}</Button>
      {isSet && <Button variant="secondary" disabled={pending} onClick={() => choose(which, "")}>{TEXTS[which].remove}</Button>}
    </div>
  );
  return (
    <section aria-label="Pictures of the group" className="group-pictures mb-6">
      <GroupBanner picture={banner} />
      <GroupCircle name={name} colour={colour} picture={picture} />
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 pt-15 sm:pt-4 sm:pl-32 lg:pl-38">{buttons("picturePhotoId", Boolean(picture))}{buttons("bannerPhotoId", Boolean(banner))}</div>
      <p role="status" className={saved ? "mx-4 mb-4 rounded-md bg-tint px-4 py-3" : undefined}>{saved}</p>
      <dialog ref={dialog} aria-labelledby="choose-title" className="m-auto w-[min(44rem,calc(100%-1rem))] rounded-md border border-line bg-surface p-5 text-ink backdrop:bg-black/50">
        <h2 id="choose-title" className="mb-1 text-lg font-bold">{TEXTS[part].title}</h2>
        <p className="mb-4 text-muted">{photos.length ? "These are the newest photos of this group. Everybody in it sees your choice." : "This group has no photos yet."} To use another picture, <Link className="text-accent underline" href={`/groups/${encodeURIComponent(groupId)}/photos`}>add it to Photos</Link> first.</p>
        {problem}
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {photos.map(({ photoId, label }) => (
            <li key={photoId}>
              <button type="button" disabled={pending || !isReady} aria-label={`Use: ${label}`} onClick={() => choose(part, photoId)} className="relative block aspect-3/2 w-full overflow-hidden rounded-lg border border-field bg-tint">
                <GroupPicture picture={{ groupId, photoId }} />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-5"><Button variant="secondary" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</Button></div>
      </dialog>
    </section>
  );
}
