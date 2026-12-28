"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { toast } from "@/components/toasts";
import { Button, Field, Notice, ProgressBar } from "@/components/ui";
import { STAGES, UnreadableFile, UPLOAD_MESSAGES, usePhotoUpload } from "@/components/use-photo-upload";
import { ApiError } from "@/lib/api/errors";
import { formatBytes } from "@/lib/format";
import { photoProblem, UploadCancelled } from "@/lib/photo-upload";

/** These are about one photo. The others can still be added. */
const ONLY_THIS = new Set(["UNSUPPORTED_IMAGE_TYPE", "FILE_TOO_LARGE", "UPLOAD_MISMATCH"]);
const count = (photos: number) => (photos === 1 ? "1 photo" : `${photos} photos`);

/** One or several photos, sent one after the other. */
export function UploadForm({ groupId, types, maximumBytes }: { groupId: string; types: string[]; maximumBytes: number }) {
  const router = useRouter();
  const { send, cancel, stage, progress } = usePhotoUpload(groupId);
  const form = useRef<HTMLFormElement>(null);
  const isRunning = useRef(false);
  /** In the album already. Another attempt with the same choice leaves them out. */
  const added = useRef(new WeakSet<File>());
  const [at, setAt] = useState<{ number: number; of: number }>();
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [note, setNote] = useState<string>();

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
    const waiting = files.filter((file) => !added.current.has(file));
    const refused: string[] = [];
    let sent = 0;
    let isStopped = false;
    for (const [i, file] of waiting.entries()) {
      setAt({ number: i + 1, of: waiting.length });
      try {
        await send(file);
        added.current.add(file);
        sent += 1;
        router.refresh();
      } catch (failure) {
        if (failure instanceof UploadCancelled) {
          setNote(sent ? `The upload was cancelled. ${count(sent)} of ${waiting.length} ${sent === 1 ? "was" : "were"} added.` : "The upload was cancelled.");
          isStopped = true;
          break;
        }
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
      <fieldset disabled={isBusy}>
        <Field
          name="photo" type="file" multiple label="Photos" accept={types.join(",")} error={invalid}
          hint={`Choose one or several, at most ${formatBytes(maximumBytes)} each. The place where a photo was taken is removed before others can see it.`}
        />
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
