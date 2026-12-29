import type { Schemas } from "./api/client";
import { ApiError } from "./api/errors";

/** Approved maximum for one photo. A group's own rules can only be stricter. */
export const MAXIMUM_PHOTO_BYTES = 10_000_000;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/**
 * The caption of a picture that was added as the photo or banner of a group. It says that the picture does not belong into the album. The same text as in apps/mobile/src/photos/rules.ts.
 */
export const GROUP_PICTURE = "circleup:group-picture";
/** The server's limit. */
export const CAPTION_LENGTH = 500;
export const FOLDER_LENGTH = 60;
/** What somebody wrote. It can never be the mark above, which would hide the photo. */
export const captionOf = (text: string) => (text.trim() === GROUP_PICTURE ? "" : text.trim());

/** Upload links last 15 minutes. After this long, ask for a new one instead of trying the old one. */
const LINK_MS = 14 * 60_000;
/** Media checks two photos at a time and asks the app to try again when it is busy. */
const BUSY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

export interface Announcement { contentType: string; byteSize: string; sha256: string; caption: string; folderId?: string }
export type Stage = "reserving" | "sending" | "checking";

export interface UploadSteps {
  reserve(input: Announcement): Promise<Schemas["CreateUploadResponse"]>;
  /** Send the bytes to storage. Answers with the HTTP status, or throws an ApiError without one. */
  send(request: Schemas["SignedRequest"], bytes: ArrayBuffer): Promise<number>;
  complete(uploadId: string): Promise<Schemas["CompleteUploadResponse"]>;
  abort(uploadId: string): Promise<unknown>;
  wait(milliseconds: number): Promise<void>;
  now(): number;
}

export class UploadCancelled extends Error {}

/** What the form can know. What the file really is, storage and Media find out. */
export function photoProblem(file: { type: string; size: number }, limits: { types: readonly string[]; bytes: number }): string | undefined {
  if (!limits.types.includes(file.type)) {
    const names = limits.types.map((type) => ({ "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP" })[type] ?? type);
    return `Choose a ${names.join(", ").replace(/, ([^,]*)$/, " or $1")} picture.`;
  }
  if (file.size === 0) return "This file is empty.";
  // The exact number: rounded, a file just above the limit would seem to fit.
  if (file.size > limits.bytes) return `This file has ${file.size.toLocaleString("en-GB")} bytes. The most is ${limits.bytes.toLocaleString("en-GB")}.`;
  return undefined;
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * One photo on its way into the album: reserve space, send the bytes to storage, have them checked.
 *
 * After a failure with an unclear outcome, `run` continues where it stopped. After a clear one it gives the
 * reserved space back and starts again. The link stays in this object: never log or store it.
 */
export class PhotoUpload {
  readonly #steps: UploadSteps;
  readonly #input: Announcement;
  readonly #bytes: ArrayBuffer;
  #reserved?: { uploadId: string; request: Schemas["SignedRequest"]; since: number; sent: boolean };
  #cancelled = false;

  constructor(steps: UploadSteps, input: Announcement, bytes: ArrayBuffer) {
    this.#steps = steps;
    this.#input = input;
    this.#bytes = bytes;
  }

  /** Answers with the ID of the photo. */
  async run(onStage: (stage: Stage) => void): Promise<string> {
    try {
      await this.#send(onStage);
      onStage("checking");
      const photoId = await this.#complete();
      this.#reserved = undefined;
      return photoId;
    } catch (error) {
      if (this.#cancelled) {
        await this.#release();
        throw new UploadCancelled();
      }
      if (!(error instanceof ApiError && error.isAmbiguous)) await this.#release();
      throw error;
    }
  }

  /** Takes effect at the next step. The caller stops a running transfer itself. */
  cancel(): void {
    this.#cancelled = true;
  }

  async #send(onStage: (stage: Stage) => void): Promise<void> {
    if (this.#reserved?.sent) return;
    for (let renewed = false; ; renewed = true) {
      if (this.#reserved && this.#steps.now() - this.#reserved.since > LINK_MS) await this.#release();
      if (!this.#reserved) {
        onStage("reserving");
        const { uploadId, upload } = await this.#steps.reserve(this.#input);
        if (!upload) throw new ApiError(502, "UNAVAILABLE", "The API returned no link");
        this.#reserved = { uploadId, request: upload, since: this.#steps.now(), sent: false };
      }
      this.#stopIfCancelled();
      onStage("sending");
      const status = await this.#steps.send(this.#reserved.request, this.#bytes);
      // 412: an earlier attempt arrived after all. The link accepts these bytes only, and only once.
      if (status < 300 || status === 412) {
        this.#reserved.sent = true;
        return this.#stopIfCancelled();
      }
      // 403: the link has expired. One new link, because a second refusal has another cause.
      if (status !== 403) throw new ApiError(503, "UNAVAILABLE", "Storage did not accept the file");
      await this.#release();
      if (renewed) throw new ApiError(403, "UPLOAD_REFUSED", "Storage refused the file");
    }
  }

  async #complete(): Promise<string> {
    for (const delay of [...BUSY_DELAYS_MS, undefined]) {
      try {
        const { uploadId } = this.#reserved!;
        return (await this.#steps.complete(uploadId)).photo?.photoId ?? uploadId;
      } catch (error) {
        const busy = error instanceof ApiError && (error.status === 503 || error.status === 504);
        if (!busy || delay === undefined) throw error;
        await this.#steps.wait(delay);
      }
    }
    throw new Error("unreachable");
  }

  #stopIfCancelled(): void {
    if (this.#cancelled) throw new UploadCancelled();
  }

  /** Give the space back. If this fails, the reservation ends by itself after 20 minutes. */
  async #release(): Promise<void> {
    const uploadId = this.#reserved?.uploadId;
    this.#reserved = undefined;
    if (uploadId) await this.#steps.abort(uploadId).catch(() => undefined);
  }
}
