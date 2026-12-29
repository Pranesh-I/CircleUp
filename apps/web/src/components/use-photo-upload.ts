"use client";

import { useEffect, useRef, useState } from "react";
import { unwrap, withKey } from "@/lib/api/client";
import { type Announcement, PhotoUpload, sha256Hex, type Stage } from "@/lib/photo-upload";
import { sendFile } from "./send-file";
import { useAction } from "./use-action";

export const STAGES: Record<Stage | "reading", string> = {
  reading: "Preparing the photo…", reserving: "Preparing the photo…", sending: "Uploading…", checking: "Checking the photo…",
};
/** Better explanations for a photo than the general ones, by reason. */
export const UPLOAD_MESSAGES = {
  STORAGE_QUOTA_EXCEEDED: "There is not enough space left in this group for this photo.",
  FILE_TOO_LARGE: "This photo is larger than the group allows.",
  UNSUPPORTED_IMAGE_TYPE: "This file is not a complete JPEG, PNG or WebP picture, is animated, or has too many pixels. Choose another one.",
  UPLOAD_MISMATCH: "The photo did not arrive as it was sent. Try again.",
  FAILED_PRECONDITION: "This upload took too long and has ended. Try again.",
  NOT_FOUND: "This upload has ended, or its folder was deleted. Go back to the photos and try again.",
  UPLOAD_REFUSED: "The photo storage refused this photo. Try again later.",
};

export class UnreadableFile extends Error {}

/** A useAction call as a promise, for steps that follow each other. */
function step<Input, Output>(run: (input: Input, onSuccess: (output: Output) => void, onFailure: (error: unknown) => void) => Promise<void>, input: Input) {
  return new Promise<Output>((resolve, reject) => { void run(input, resolve, reject); });
}

/** Sends one photo at a time into the album of a group. */
export function usePhotoUpload(groupId: string) {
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
  const running = useRef<{ upload?: PhotoUpload; stop: AbortController }>(undefined);
  /** Kept after a failure, so that another attempt with the same photo continues it. */
  const previous = useRef<{ file: File; upload: PhotoUpload }>(undefined);
  const [stage, setStage] = useState<Stage | "reading">();
  const [progress, setProgress] = useState(0);
  // Leaving the page stops the transfer.
  useEffect(() => () => running.current?.stop.abort(), []);

  /** Rejects with an ApiError, UploadCancelled or UnreadableFile. */
  async function send(file: File, caption = "", folderId?: string): Promise<string> {
    const attempt: { upload?: PhotoUpload; stop: AbortController } = { stop: new AbortController() };
    running.current = attempt;
    setProgress(0);
    setStage("reading");
    try {
      const upload = previous.current?.file === file ? previous.current.upload : await prepare(file, caption, folderId);
      previous.current = { file, upload };
      attempt.upload = upload;
      if (attempt.stop.signal.aborted) upload.cancel();
      const photoId = await upload.run(setStage);
      previous.current = undefined;
      return photoId;
    } catch (error) {
      if (attempt.stop.signal.aborted) previous.current = undefined;
      throw error;
    } finally {
      running.current = undefined;
      setStage(undefined);
    }
  }

  async function prepare(file: File, caption: string, folderId: string | undefined): Promise<PhotoUpload> {
    const bytes = await file.arrayBuffer().catch(() => { throw new UnreadableFile(); });
    return new PhotoUpload({
      reserve: (body) => step(reserve.run, body),
      send: (request, body) => sendFile(request, body, running.current!.stop.signal, setProgress),
      complete: (id) => step(complete.run, id),
      abort: (id) => step(abort.run, id),
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: () => performance.now(),
    }, { contentType: file.type, byteSize: String(file.size), sha256: await sha256Hex(bytes), caption, ...(folderId && { folderId }) }, bytes);
  }

  function cancel() {
    running.current?.upload?.cancel();
    running.current?.stop.abort();
  }

  return { send, cancel, stage, progress };
}
