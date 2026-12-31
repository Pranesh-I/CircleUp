"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useIsReady } from "@/components/button";
import { Button, ButtonLink } from "@/components/ui";
import { useSignedImage } from "@/components/use-signed-image";
import { ApiError } from "@/lib/api/errors";

const AGAIN_MS = 2_000;
const TRIES = 15;
const reasonOf = (error: unknown) => (error instanceof ApiError ? error.reason : undefined);

/** A photo of the album in the conversation. Media decides who may see it. */
export function ChatPhoto({ groupId, photoId, label }: { groupId: string; photoId: string; label: string }) {
  const { url, failed, error, onError, retry } = useSignedImage({ groupId, photoId, variant: "PHOTO_VARIANT_THUMBNAIL" });
  const isReady = useIsReady();
  const [isOpen, setOpen] = useState(false);
  const [tries, setTries] = useState(0);
  // The small picture is made after the upload. Look a few times, then the person decides.
  const isEarly = failed && reasonOf(error) === "FAILED_PRECONDITION" && tries < TRIES;
  const again = useEffectEvent(() => { setTries(tries + 1); retry(); });
  useEffect(() => {
    if (!isEarly) return;
    const timer = setTimeout(() => again(), AGAIN_MS);
    return () => clearTimeout(timer);
  }, [isEarly]);

  if (failed && !isEarly) {
    return reasonOf(error) === "NOT_FOUND" ? <p className="chat-photo is-gone">This photo is no longer available</p> : (
      <div className="chat-photo is-gone"><p>The photo could not be loaded</p><Button variant="secondary" onClick={retry}>Try again</Button></div>
    );
  }
  return (
    <>
      <button type="button" disabled={!isReady} aria-haspopup="dialog" aria-label={`Open the photo: ${label}`} className="chat-photo" onClick={() => setOpen(true)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- not next/image: its optimizer would fetch and cache a private photo on the server */}
        {url ? <img src={url} alt="" referrerPolicy="no-referrer" onError={onError} className="arrives" /> : <><span className="bone is-photo" /><span className="sr-only">Loading…</span></>}
      </button>
      {isOpen && <OpenPhoto groupId={groupId} photoId={photoId} label={label} onClose={() => setOpen(false)} />}
    </>
  );
}

function OpenPhoto({ groupId, photoId, label, onClose }: { groupId: string; photoId: string; label: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { url, failed, error, onError, retry } = useSignedImage({ groupId, photoId, variant: "PHOTO_VARIANT_ORIGINAL" });
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} aria-label={label} onClose={onClose} className="dialog m-auto w-[min(56rem,calc(100%-1rem))] rounded-lg border border-line bg-surface p-4 text-ink backdrop:bg-black/70">
      {failed ? <p role="alert" className="mb-3">{reasonOf(error) === "NOT_FOUND" ? "This photo is no longer available." : "The photo could not be loaded. Check your connection and try again."}</p>
        : !url ? <div role="status" className="photo-outline"><span className="bone is-photo" /><span className="sr-only">Loading…</span></div>
          // eslint-disable-next-line @next/next/no-img-element -- see above
          : <img src={url} alt={label} referrerPolicy="no-referrer" onError={onError} className="arrives mx-auto mb-3 h-auto max-h-[72dvh] w-auto max-w-full rounded-md" />}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => dialog.current?.close()}>Close</Button>
        {failed && <Button variant="secondary" onClick={retry}>Try again</Button>}
        <ButtonLink variant="secondary" href={`/groups/${encodeURIComponent(groupId)}/photos`}>Open the album</ButtonLink>
      </div>
    </dialog>
  );
}
