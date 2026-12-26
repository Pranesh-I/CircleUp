"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Face } from "@/components/face";
import { ReportButton } from "@/components/report-button";
import { Time } from "@/components/time";
import { Button, Notice } from "@/components/ui";
import { useIsReady } from "@/components/button";
import { useTimeZone } from "@/components/use-time-zone";
import { useDownloadLink, useSignedImage } from "@/components/use-signed-image";
import { formatBytes, formatClock, formatDate } from "@/lib/format";

export interface GalleryPhoto {
  groupId: string; photoId: string; caption: string; uploader: string; added?: string;
  isMine: boolean;
  contentType: string; byteSize: number; width: number; height: number; thumbnailReady: boolean;
}

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const describe = (photo: GalleryPhoto) => photo.caption || `Photo by ${photo.uploader}`;

const REFRESH_MS = 2_000;
const REFRESHES = 15;

/** Photos of one person on one day that follow each other, like one message in a chat. */
function runsOf(photos: GalleryPhoto[], dayOf: (photo: GalleryPhoto) => string): GalleryPhoto[][] {
  const runs: GalleryPhoto[][] = [];
  for (const photo of photos) {
    const last = runs.at(-1);
    if (last && dayOf(last[0]!) === dayOf(photo) && last[0]!.uploader === photo.uploader && last[0]!.isMine === photo.isMine) last.push(photo);
    else runs.push([photo]);
  }
  return runs;
}

export function Gallery({ photos }: { photos: GalleryPhoto[] }) {
  const router = useRouter();
  const zone = useTimeZone();
  const dayOf = (photo: GalleryPhoto) => formatDate(photo.added, zone);
  const [open, setOpen] = useState<GalleryPhoto>();
  const [refreshes, setRefreshes] = useState(0);
  const waiting = photos.some((photo) => !photo.thumbnailReady);
  // Previews are made after the upload. Look a few times, then stop.
  useEffect(() => {
    if (!waiting || refreshes >= REFRESHES) return;
    const timer = setTimeout(() => {
      setRefreshes(refreshes + 1);
      router.refresh();
    }, REFRESH_MS);
    return () => clearTimeout(timer);
  }, [waiting, refreshes, router]);

  return (
    <>
      {runsOf(photos, dayOf).map((run, i, runs) => {
        const [first] = run as [GalleryPhoto];
        const { uploader, isMine, photoId } = first;
        const day = dayOf(first);
        const before = runs[i - 1]?.[0];
        return (
          <div key={photoId}>
            {(!before || dayOf(before) !== day) && <p className="photo-day">{day}</p>}
            <div className={`photo-run ${isMine ? "is-mine" : ""}`}>
              {!isMine && <Face name={uploader} />}
              <div className="min-w-0">
                <p className="mb-1 text-sm font-medium break-words">{isMine ? "You" : uploader}</p>
                <ul>
                  {run.map((photo) => (
                    <li key={photo.photoId}>
                      {photo.thumbnailReady
                        ? <Thumbnail photo={photo} onOpen={() => setOpen(photo)} />
                        : <OpenButton photo={photo} onOpen={() => setOpen(photo)}>Preview is being prepared</OpenButton>}
                      <p className="mt-1 truncate text-sm">{photo.caption}</p>
                      <p className="text-sm text-muted"><time dateTime={photo.added}>{formatClock(photo.added, zone)}</time></p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        );
      })}
      {open && <Viewer key={open.photoId} photo={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function OpenButton({ photo, onOpen, children }: { photo: GalleryPhoto; onOpen: () => void; children: React.ReactNode }) {
  const isReady = useIsReady();
  return (
    <button
      type="button" disabled={!isReady} aria-haspopup="dialog" aria-label={`Open: ${describe(photo)}`} onClick={onOpen}
      className="flex aspect-3/2 w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-tint p-0 text-sm text-muted"
    >
      {children}
    </button>
  );
}

function Thumbnail({ photo, onOpen }: { photo: GalleryPhoto; onOpen: () => void }) {
  const { url, failed, onError, retry } = useSignedImage({ groupId: photo.groupId, photoId: photo.photoId, variant: "PHOTO_VARIANT_THUMBNAIL" });
  return (
    <>
      <OpenButton photo={photo} onOpen={onOpen}>
        {failed ? "Preview not available" : !url ? "Loading…" : (
          // Not next/image: its optimizer would fetch and cache a private photo on the server.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" referrerPolicy="no-referrer" onError={onError} className="size-full object-cover" />
        )}
      </OpenButton>
      {failed && <div className="mt-2"><Button variant="secondary" aria-label={`Load the preview again: ${describe(photo)}`} onClick={retry}>Try again</Button></div>}
    </>
  );
}

function Viewer({ photo, onClose }: { photo: GalleryPhoto; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ref = { groupId: photo.groupId, photoId: photo.photoId, variant: "PHOTO_VARIANT_ORIGINAL" } as const;
  const { url, failed, error, onError, retry } = useSignedImage(ref);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog
      ref={dialog} aria-labelledby="photo-title"
      // Not when a dialog inside it is closed: React passes that on.
      onClose={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto w-[min(56rem,calc(100%-1rem))] rounded-md border border-line bg-surface p-4 text-ink backdrop:bg-black/70"
    >
      <h2 id="photo-title" className="text-lg font-bold break-words">{describe(photo)}</h2>
      <p className="mb-3 text-sm break-words text-muted">
        {photo.uploader}, <Time at={photo.added} />. {photo.width} × {photo.height} pixels, {formatBytes(photo.byteSize)}
      </p>
      {failed ? (
        <>
          {error ? <ErrorNotice error={error} messages={{ NOT_FOUND: "This photo was deleted." }} /> : <Notice tone="danger">The photo could not be loaded. Check your connection and try again.</Notice>}
          <div className="mb-3"><Button variant="secondary" onClick={retry}>Try again</Button></div>
        </>
      ) : !url ? <p role="status" className="py-16 text-center text-muted">Loading…</p> : (
        // eslint-disable-next-line @next/next/no-img-element -- see Thumbnail
        <img src={url} alt={describe(photo)} width={photo.width} height={photo.height} referrerPolicy="no-referrer" onError={onError} className="mx-auto mb-3 h-auto max-h-[65dvh] w-auto max-w-full" />
      )}
      <Download photo={photo} onClose={() => dialog.current?.close()} />
      {!photo.isMine && <div className="mt-3"><ReportButton title="Report this photo" subject="PHOTO" subjectId={photo.photoId} groupId={photo.groupId} /></div>}
    </dialog>
  );
}

function Download({ photo, onClose }: { photo: GalleryPhoto; onClose: () => void }) {
  const link = useDownloadLink();
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const busy = link.pending || state === "loading";

  /** Through memory, because browsers ignore the name of a download from another origin and would leave the page. */
  async function save(url: string) {
    setState("loading");
    try {
      const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
      if (!response.ok) throw new Error("refused");
      const local = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = local;
      anchor.download = `circleup-${photo.photoId.slice(0, 8)}.${EXTENSIONS[photo.contentType] ?? "img"}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(local), 60_000);
      setState("idle");
    } catch {
      setState("failed"); // Not the error itself: its text could contain the link.
    }
  }

  return (
    <>
      <ErrorNotice error={link.error} messages={{ NOT_FOUND: "This photo was deleted." }} />
      {state === "failed" && !busy && <Notice tone="danger">The download did not finish. Check your connection and try again.</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={busy}
          onClick={() => {
            setState("idle");
            void link.run({ groupId: photo.groupId, photoId: photo.photoId, variant: "PHOTO_VARIANT_ORIGINAL" }, save);
          }}
        >
          {busy ? "Downloading…" : "Download"}
        </Button>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </>
  );
}
