"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { sendFile } from "@/components/send-file";
import { Button, Field, Notice, ProgressBar } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";
import { type Announcement, CAPTION_LENGTH, PhotoUpload, photoProblem, sha256Hex, type Stage, UploadCancelled } from "@/lib/photo-upload";
import { formatBytes } from "@/lib/format";

const STAGES: Record<Stage | "reading", string> = {
  reading: "Preparing the photo…", reserving: "Preparing the photo…", sending: "Uploading…", checking: "Checking the photo…",
};
const MESSAGES = {
  STORAGE_QUOTA_EXCEEDED: "There is not enough space left in this group for this photo.",
  FILE_TOO_LARGE: "This photo is larger than the group allows.",
  UNSUPPORTED_IMAGE_TYPE: "This file is not a complete JPEG, PNG or WebP picture, is animated, or has too many pixels. Choose another one.",
  UPLOAD_MISMATCH: "The photo did not arrive as it was sent. Try again.",
  FAILED_PRECONDITION: "This upload took too long and has ended. Try again.",
  NOT_FOUND: "This upload took too long and has ended. Try again.",
  UPLOAD_REFUSED: "The photo storage refused this photo. Try again later.",
};

/** A useAction call as a promise, for steps that follow each other. */
function step<Input, Output>(run: (input: Input, onSuccess: (output: Output) => void, onFailure: (error: unknown) => void) => Promise<void>, input: Input) {
  return new Promise<Output>((resolve, reject) => { void run(input, resolve, reject); });
}

export function UploadForm({ groupId, types, maximumBytes }: { groupId: string; types: string[]; maximumBytes: number }) {
  const router = useRouter();
  const inGroup = { groupId };
  const reserve = useAction((api, body: Announcement, key) => unwrap(
    api.POST("/v1/groups/{groupId}/uploads", { params: { path: inGroup, header: withKey(key) }, body }),
  ));
  const complete = useAction((api, uploadId: string, key) => unwrap(
    api.POST("/v1/groups/{groupId}/uploads/{uploadId}/complete", { params: { path: { ...inGroup, uploadId }, header: withKey(key) } }),
  ));
  const abort = useAction((api, uploadId: string, key) => unwrap(
    api.DELETE("/v1/groups/{groupId}/uploads/{uploadId}", { params: { path: { ...inGroup, uploadId }, header: withKey(key) } }),
  ));

  const form = useRef<HTMLFormElement>(null);
  const running = useRef<{ upload?: PhotoUpload; stop: AbortController }>(undefined);
  /** Kept after a failure, so that another attempt with the same photo continues it. */
  const previous = useRef<{ file: File; caption: string; upload: PhotoUpload }>(undefined);
  const [stage, setStage] = useState<Stage | "reading">();
  const [progress, setProgress] = useState(0);
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [result, setResult] = useState<"added" | "cancelled">();
  // Leaving the page stops the transfer.
  useEffect(() => () => running.current?.stop.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    const elements = event.currentTarget.elements;
    const input = elements.namedItem("photo") as HTMLInputElement;
    const caption = (elements.namedItem("caption") as HTMLInputElement).value.trim();
    const file = input.files?.[0];
    const problem = file ? photoProblem(file, { types, bytes: maximumBytes }) : "Choose a photo.";
    setInvalid(problem);
    setError(undefined);
    setResult(undefined);
    if (!file || problem) {
      input.focus();
      return;
    }

    const attempt: { upload?: PhotoUpload; stop: AbortController } = { stop: new AbortController() };
    running.current = attempt;
    setProgress(0);
    setStage("reading");
    try {
      const last = previous.current;
      const upload = last?.file === file && last.caption === caption ? last.upload : await prepare(file, caption);
      previous.current = { file, caption, upload };
      attempt.upload = upload;
      if (attempt.stop.signal.aborted) upload.cancel();
      await upload.run(setStage);
      previous.current = undefined;
      form.current?.reset();
      setResult("added");
      router.refresh();
    } catch (failure) {
      if (failure instanceof UploadCancelled) {
        previous.current = undefined;
        setResult("cancelled");
      } else {
        setError(failure);
      }
    } finally {
      running.current = undefined;
      setStage(undefined);
    }
  }

  async function prepare(file: File, caption: string): Promise<PhotoUpload> {
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch {
      setInvalid("This file could not be read. Choose it again.");
      throw undefined; // Shown at the field.
    }
    return new PhotoUpload({
      reserve: (body) => step(reserve.run, body),
      send: (request, body) => sendFile(request, body, running.current!.stop.signal, setProgress),
      complete: (id) => step(complete.run, id),
      abort: (id) => step(abort.run, id),
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: () => performance.now(),
    }, { contentType: file.type, byteSize: String(file.size), sha256: await sha256Hex(bytes), caption }, bytes);
  }

  function cancel() {
    running.current?.upload?.cancel();
    running.current?.stop.abort();
  }

  return (
    <form ref={form} onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={error} messages={MESSAGES} />
      {result && <Notice>{result === "added" ? "Your photo was added." : "The upload was cancelled."}</Notice>}
      <fieldset disabled={Boolean(stage)}>
        <Field
          name="photo" type="file" label="Photo" accept={types.join(",")} error={invalid}
          hint={`At most ${formatBytes(maximumBytes)}. The place where it was taken is removed before others can see it.`}
        />
        <Field name="caption" label="Caption (optional)" maxLength={CAPTION_LENGTH} autoComplete="off" />
      </fieldset>
      {stage && (
        <div className="mb-4">
          <p id="upload-stage" role="status" className="mb-1">{STAGES[stage]}</p>
          <ProgressBar aria-labelledby="upload-stage" {...(stage === "sending" && { value: progress, max: 1 })} />
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={Boolean(stage)}>{stage ? "Adding…" : error ? "Try again" : "Add photo"}</Button>
        {stage && stage !== "checking" && <Button variant="secondary" onClick={cancel}>Cancel</Button>}
      </div>
    </form>
  );
}
