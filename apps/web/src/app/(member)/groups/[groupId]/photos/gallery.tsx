"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Face } from "@/components/face";
import { Icon } from "@/components/icon";
import { ReportButton } from "@/components/report-button";
import { Time } from "@/components/time";
import { toast } from "@/components/toasts";
import { Button, ButtonLink, Empty, Notice } from "@/components/ui";
import { useIsReady } from "@/components/button";
import { useTimeZone } from "@/components/use-time-zone";
import { useDownloadLink, useSignedImage } from "@/components/use-signed-image";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatBytes, formatClock, formatDate } from "@/lib/format";
import { collapse } from "@/lib/motion";
import type { AlbumFolder } from "./folders";
import { MovePhotos } from "./move-photos";

export interface GalleryPhoto {
  groupId: string; photoId: string; caption: string; uploader: string; added?: string;
  isMine: boolean;
  contentType: string; byteSize: number; width: number; height: number; thumbnailReady: boolean;
  /** Who added it, and the owner of the group. Media checks that again. */
  canDelete: boolean;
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

/** The oldest first, in a frame that starts at its end, like a chat. `older` and `newest` are addresses of other parts of the album. */
export function Gallery({ photos, older, newest, folders = [], folderId }: { photos: GalleryPhoto[]; folders?: AlbumFolder[]; /** The open one. */ folderId?: string; older?: string; newest?: string }) {
  const router = useRouter();
  const zone = useTimeZone();
  const dayOf = (photo: GalleryPhoto) => formatDate(photo.added, zone);
  const [open, setOpen] = useState<GalleryPhoto>();
  /** The photos chosen to be moved. Undefined: nobody is choosing. */
  const [chosen, setChosen] = useState<string[]>();
  const movable = photos.filter(({ canDelete }) => canDelete);
  const box = useRef<HTMLDivElement>(null);
  const last = photos.at(-1)?.photoId;
  useLayoutEffect(() => { box.current!.scrollTop = box.current!.scrollHeight; }, [last]);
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
      {folders.length > 0 && movable.length > 0 && (chosen
        ? <MovePhotos groupId={movable[0]!.groupId} folders={folders} from={folderId} photoIds={chosen.filter((id) => movable.some(({ photoId }) => photoId === id))} onEnd={() => setChosen(undefined)} />
        : <div className="mb-3"><Button variant="secondary" onClick={() => setChosen([])}>Move photos</Button></div>)}
      <div ref={box} role="region" aria-label="Album" tabIndex={0} className="album">
      {older && <div className="mb-4 text-center"><ButtonLink href={older} variant="secondary">Older photos</ButtonLink></div>}
      {photos.length === 0 && <Empty icon="photo">There are no photos {newest ? "on this page" : folderId ? "in this folder yet" : "yet"}.</Empty>}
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
                    <li key={photo.photoId} data-photo={photo.photoId}>
                      {photo.thumbnailReady
                        ? <Thumbnail photo={photo} onOpen={() => setOpen(photo)} />
                        : <OpenButton photo={photo} onOpen={() => setOpen(photo)}>Preview is being prepared</OpenButton>}
                      {chosen && photo.canDelete && (
                        <label className="flex min-h-11 items-center gap-2">
                          <input
                            type="checkbox" className="size-5 shrink-0 accent-accent" aria-label={`Choose: ${describe(photo)}`} checked={chosen.includes(photo.photoId)}
                            onChange={(event) => setChosen(event.target.checked ? [...chosen, photo.photoId] : chosen.filter((id) => id !== photo.photoId))}
                          />
                          Choose
                        </label>
                      )}
                      {photo.caption && <p className="mt-1 truncate text-sm">{photo.caption}</p>}
                      <p className="text-sm text-muted"><time dateTime={photo.added}>{formatClock(photo.added, zone)}</time></p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        );
      })}
      {newest && <div className="text-center"><ButtonLink href={newest} variant="secondary">Newest photos</ButtonLink></div>}
      </div>
      {open && (
        <Viewer
          photo={open} photos={photos} onShow={setOpen} onClose={() => setOpen(undefined)}
          onDeleted={() => {
            const { photoId } = open;
            setOpen(undefined);
            toast("The photo was deleted.");
            // The photo that was open is gone, so the keyboard continues at the album.
            box.current?.focus({ preventScroll: true });
            void collapse(box.current?.querySelector<HTMLElement>(`[data-photo="${CSS.escape(photoId)}"]`)).then(() => router.refresh());
          }}
        />
      )}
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
        {failed ? "Preview not available" : !url ? <><span className="bone is-photo" /><span className="sr-only">Loading…</span></> : (
          // Not next/image: its optimizer would fetch and cache a private photo on the server.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" referrerPolicy="no-referrer" onError={onError} className="arrives size-full object-cover" />
        )}
      </OpenButton>
      {failed && <div className="mt-2"><Button variant="secondary" aria-label={`Load the preview again: ${describe(photo)}`} onClick={retry}>Try again</Button></div>}
    </>
  );
}

/** One photo, and the ones around it to go on to. */
function Viewer({ photo, photos, onShow, onClose, onDeleted }: { photo: GalleryPhoto; photos: GalleryPhoto[]; onShow: (photo: GalleryPhoto) => void; onClose: () => void; onDeleted: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const at = photos.findIndex(({ photoId }) => photoId === photo.photoId);
  const go = (step: number) => { const next = photos[at + step]; if (next) onShow(next); };
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog
      ref={dialog} aria-labelledby="photo-title"
      // Not when a dialog inside it is closed: React passes that on.
      onClose={(event) => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={(event) => { if (event.target instanceof Element && event.target.closest("dialog") === dialog.current) go({ ArrowLeft: -1, ArrowRight: 1 }[event.key] ?? 0); }}
      className="dialog m-auto w-[min(56rem,calc(100%-1rem))] rounded-lg border border-line bg-surface p-4 text-ink backdrop:bg-black/70"
    >
      <OpenPhoto key={photo.photoId} photo={photo} onClose={() => dialog.current?.close()} onDeleted={onDeleted}>
        {photos.length > 1 && <Carousel photos={photos} at={at} onShow={onShow} go={go} />}
      </OpenPhoto>
    </dialog>
  );
}

/** The photo in the middle stands in front. The others lie further back, the more the further they are away. */
function Carousel({ photos, at, onShow, go }: { photos: GalleryPhoto[]; at: number; onShow: (photo: GalleryPhoto) => void; go: (step: number) => void }) {
  return (
    <div className="carousel">
      <button type="button" aria-label="Photo before" className="round-button" disabled={at <= 0} onClick={() => go(-1)}><Icon name="back" /></button>
      <ul>
        {photos.map((photo, i) => Math.abs(i - at) <= 2 && (
          <li key={photo.photoId} className={`depth${i - at}`}>
            <button type="button" aria-label={`Show: ${describe(photo)}`} aria-current={i === at} onClick={() => onShow(photo)}><Small photo={photo} /></button>
          </li>
        ))}
      </ul>
      <button type="button" aria-label="Photo after" className="round-button" disabled={at >= photos.length - 1} onClick={() => go(1)}><Icon name="next" /></button>
    </div>
  );
}

function Small({ photo: { groupId, photoId } }: { photo: GalleryPhoto }) {
  const { url, failed, onError } = useSignedImage({ groupId, photoId, variant: "PHOTO_VARIANT_THUMBNAIL" });
  // eslint-disable-next-line @next/next/no-img-element -- see Thumbnail
  return url ? <img src={url} alt="" referrerPolicy="no-referrer" onError={onError} className="arrives size-full object-cover" /> : failed ? <Icon name="photo" /> : <span className="bone is-photo" />;
}

function OpenPhoto({ photo, onClose, onDeleted, children }: { photo: GalleryPhoto; onClose: () => void; onDeleted: () => void; children: React.ReactNode }) {
  const ref = { groupId: photo.groupId, photoId: photo.photoId, variant: "PHOTO_VARIANT_ORIGINAL" } as const;
  const { url, failed, error, onError, retry } = useSignedImage(ref);
  return (
    <>
      <h2 id="photo-title" className="text-lg font-bold break-words">{describe(photo)}</h2>
      <p className="mb-3 text-sm break-words text-muted">
        {photo.uploader}, <Time at={photo.added} />. {photo.width} × {photo.height} pixels, {formatBytes(photo.byteSize)}
      </p>
      {failed ? (
        <>
          {error ? <ErrorNotice error={error} messages={{ NOT_FOUND: "This photo was deleted." }} /> : <Notice tone="danger">The photo could not be loaded. Check your connection and try again.</Notice>}
          <div className="mb-3"><Button variant="secondary" onClick={retry}>Try again</Button></div>
        </>
      ) : !url ? <div role="status" className="photo-outline"><span className="bone is-photo" /><span className="sr-only">Loading…</span></div> : (
        // eslint-disable-next-line @next/next/no-img-element -- see Thumbnail
        <img src={url} alt={describe(photo)} width={photo.width} height={photo.height} referrerPolicy="no-referrer" onError={onError} className="arrives mx-auto mb-3 h-auto max-h-[58dvh] w-auto max-w-full rounded-md" />
      )}
      {children}
      <Download photo={photo} onClose={onClose} />
      {photo.canDelete && <div className="mt-3"><DeletePhoto photo={photo} onDeleted={onDeleted} /></div>}
      {!photo.isMine && <div className="mt-3"><ReportButton title="Report this photo" subject="PHOTO" subjectId={photo.photoId} groupId={photo.groupId} /></div>}
    </>
  );
}

function DeletePhoto({ photo: { groupId, photoId }, onDeleted }: { photo: GalleryPhoto; onDeleted: () => void }) {
  return (
    <ConfirmAction
      label="Delete photo" title="Delete this photo?" confirm="Delete" confirming="Deleting…" isHeld
      perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/photos/{photoId}", { params: { path: { groupId, photoId }, header: withKey(key) } })).catch((error: unknown) => {
        // Already gone, for example after a lost answer.
        if (error instanceof ApiError && error.status === 404 && error.reason === "NOT_FOUND") return;
        throw error;
      })}
      onDone={onDeleted}
      messages={{ PERMISSION_DENIED: "Only the person who added this photo or the group’s owner can delete it." }}
    >
      It disappears for everybody in the group, and its space becomes free. Copies that somebody has downloaded stay. This cannot be undone.
    </ConfirmAction>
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
