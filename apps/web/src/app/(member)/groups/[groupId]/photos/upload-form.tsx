"use client";

import { useRouter } from "next/navigation";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { toast } from "@/components/toasts";
import { Button, Field, Notice, ProgressBar } from "@/components/ui";
import { STAGES, UnreadableFile, UPLOAD_MESSAGES, usePhotoUpload } from "@/components/use-photo-upload";
import { ApiError } from "@/lib/api/errors";
import { formatBytes } from "@/lib/format";
import { CAPTION_LENGTH, captionOf, photoProblem, UploadCancelled } from "@/lib/photo-upload";

/** These are about one photo. The others can still be added. */
const ONLY_THIS = new Set(["UNSUPPORTED_IMAGE_TYPE", "FILE_TOO_LARGE", "UPLOAD_MISMATCH"]);
const count = (photos: number) => (photos === 1 ? "1 photo" : `${photos} photos`);

interface Chosen { file: File; caption: string; /** A small copy for this page only. */ preview?: string }

/** Undefined if the browser cannot read the file as a picture. */
async function previewOf(file: File): Promise<string | undefined> {
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, 160 / Math.min(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return canvas.toDataURL("image/webp", 0.8);
  } catch {
    return undefined;
  }
}

/** One or several photos, sent one after the other. Each can have a caption. */
export function UploadForm({ groupId, types, maximumBytes, folderId }: { groupId: string; /** The open folder. */ folderId?: string; types: string[]; maximumBytes: number }) {
  const router = useRouter();
  const { send, cancel, stage, progress } = usePhotoUpload(groupId);
  const form = useRef<HTMLFormElement>(null);
  const isRunning = useRef(false);
  const [chosen, setChosen] = useState<Chosen[]>([]);
  /** In the album already. Another attempt with the same choice leaves them out. */
  const [added, setAdded] = useState<File[]>([]);
  /** Another attempt continues this one, with the caption it was announced with. */
  const [started, setStarted] = useState<File>();
  const latest = useRef<File[]>([]);
  const [at, setAt] = useState<{ number: number; of: number }>();
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [note, setNote] = useState<string>();

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...event.currentTarget.files ?? []];
    latest.current = files;
    setChosen(files.map((file) => ({ file, caption: "" })));
    setAdded([]);
    setStarted(undefined);
    setInvalid(undefined); // It was about the choice before.
    // One after the other: large photos need much memory while they are read.
    for (const file of files) {
      if (latest.current !== files) return;
      if (photoProblem(file, { types, bytes: maximumBytes })) continue;
      const preview = await previewOf(file);
      if (latest.current === files) setChosen((all) => all.map((one) => (one.file === file ? { ...one, preview } : one)));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRunning.current) return;
    const input = event.currentTarget.elements.namedItem("photo") as HTMLInputElement;
    const files = [...input.files ?? []];
    const problems = files.flatMap((file) => {
      const problem = photoProblem(file, { types, bytes: maximumBytes });
      return problem ? [files.length > 1 ? `${file.name}: ${problem}` : problem] : [];
    });
    const problem = files.length ? problems.join(" ") : "Choose a photo.";
    setInvalid(problem || undefined);
    setError(undefined);
    setNote(undefined);
    if (problem) return input.focus();

    isRunning.current = true;
    const waiting = files.filter((file) => !added.includes(file));
    const refused: string[] = [];
    let sent = 0;
    let isStopped = false;
    for (const [i, file] of waiting.entries()) {
      setAt({ number: i + 1, of: waiting.length });
      try {
        await send(file, captionOf(chosen.find((one) => one.file === file)?.caption ?? ""), folderId);
        setAdded((all) => [...all, file]);
        setStarted(undefined);
        sent += 1;
        router.refresh();
      } catch (failure) {
        if (failure instanceof UploadCancelled) {
          setNote(sent ? `The upload was cancelled. ${count(sent)} of ${waiting.length} ${sent === 1 ? "was" : "were"} added.` : "The upload was cancelled.");
          setStarted(undefined);
          isStopped = true;
          break;
        }
        setStarted(file);
        if (failure instanceof UnreadableFile) setInvalid("This file could not be read. Choose it again.");
        else setError(failure);
        refused.push(file.name);
        if (!(failure instanceof UnreadableFile || (failure instanceof ApiError && ONLY_THIS.has(failure.reason)))) {
          isStopped = true;
          break;
        }
      }
    }
    if (refused.length && waiting.length > 1) {
      setNote(`${sent} of ${count(waiting.length)} ${sent === 1 ? "was" : "were"} added. ${isStopped ? "“Try again” goes on with the rest." : `Not added: ${refused.join(", ")}.`}`);
    }
    if (sent && !refused.length && !isStopped) {
      form.current?.reset();
      latest.current = [];
      setChosen([]);
      toast(sent === 1 ? "Your photo was added." : `Your ${sent} photos were added.`);
    }
    isRunning.current = false;
    setAt(undefined);
  }

  const isBusy = at !== undefined;
  return (
    <form ref={form} onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} messages={UPLOAD_MESSAGES} />
      {note && <Notice>{note}</Notice>}
      <fieldset disabled={isBusy} className="min-w-0">
        <Field
          name="photo" type="file" multiple label="Photos" accept={types.join(",")} error={invalid} onChange={(event) => void choose(event)}
          hint={`Choose one or several, at most ${formatBytes(maximumBytes)} each. The place where a photo was taken is removed before others can see it.`}
        />
        {chosen.length > 0 && (
          <ul aria-label="Chosen photos" className="mb-4 grid grid-cols-1 gap-3">
            {chosen.map(({ file, caption, preview }, i) => (
              <li key={i} className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- a copy that exists only on this page */}
                {preview ? <img src={preview} alt="" className="size-16 shrink-0 rounded-md object-cover" /> : <span className="size-16 shrink-0 rounded-md bg-tint" />}
                <div className="min-w-0 flex-1">
                  <p className="mb-1 truncate text-sm text-muted">{file.name}</p>
                  {added.includes(file) ? <p className="text-sm font-medium">Added</p> : (
                    <input
                      type="text" aria-label={`Caption for ${file.name}, optional`} placeholder="Add a caption (optional)" autoComplete="off" maxLength={CAPTION_LENGTH}
                      value={caption} readOnly={file === started}
                      onChange={(event) => { const text = event.target.value; setChosen((all) => all.map((one) => (one.file === file ? { ...one, caption: text } : one))); }}
                      className="min-h-11 w-full rounded-md border border-field bg-surface px-3 py-2 read-only:bg-tint"
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      {at && stage && (
        <div className="mb-4">
          <p id="upload-stage" role="status" className="mb-1">{at.of > 1 && `Photo ${at.number} of ${at.of}. `}{STAGES[stage]}</p>
          <ProgressBar aria-labelledby="upload-stage" {...(stage === "sending" && { value: progress, max: 1 })} />
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isBusy}>{isBusy ? "Adding…" : error ? "Try again" : "Add photos"}</Button>
        {isBusy && stage !== "checking" && <Button variant="secondary" onClick={cancel}>Cancel</Button>}
      </div>
    </form>
  );
}
