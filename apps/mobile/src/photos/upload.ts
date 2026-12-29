import type { Schemas } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

/** The same steps as in apps/web/src/lib/photo-upload.ts. */

/** Upload links last 15 minutes. After this long, ask for a new one instead of trying the old one. */
const LINK_MS = 14 * 60_000;
/** Media checks two photos at a time and asks the app to try again when it is busy. */
const BUSY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

export interface Announcement { contentType: string; byteSize: string; sha256: string; caption: string; folderId?: string }
export type Stage = "reserving" | "sending" | "checking";

export interface UploadSteps {
  reserve(input: Announcement): Promise<Schemas["CreateUploadResponse"]>;
  /** Send the file to storage. Answers with the HTTP status, or throws an ApiError without one. */
  send(request: Schemas["SignedRequest"]): Promise<number>;
  complete(uploadId: string): Promise<Schemas["CompleteUploadResponse"]>;
  abort(uploadId: string): Promise<unknown>;
  wait(milliseconds: number): Promise<void>;
  now(): number;
}

export class UploadCancelled extends Error {}

/**
 * One photo on its way into the album: reserve space, send the file to storage, have it checked.
 *
 * After a failure with an unclear outcome, `run` continues where it stopped. After a clear one it gives the reserved space back and
 * starts again. The link stays in this object: never log or store it.
 */
export class PhotoUpload {
  readonly #steps: UploadSteps;
  readonly #input: Announcement;
  #reserved?: { uploadId: string; request: Schemas["SignedRequest"]; since: number; sent: boolean };
  #isRunning = false;
  #isCancelled = false;

  constructor(steps: UploadSteps, input: Announcement) {
    this.#steps = steps;
    this.#input = input;
  }

  /** Answers with the ID of the photo. */
  async run(onStage: (stage: Stage) => void): Promise<string> {
    this.#isRunning = true;
    try {
      await this.#send(onStage);
      onStage("checking");
      const photoId = await this.#complete();
      this.#reserved = undefined;
      return photoId;
    } catch (error) {
      if (this.#isCancelled) {
        await this.#release();
        throw new UploadCancelled();
      }
      if (!(error instanceof ApiError && error.isAmbiguous)) await this.#release();
      throw error;
    } finally {
      this.#isRunning = false;
    }
  }

  /** Takes effect at the next step, and gives the space back. The caller stops a running transfer itself. */
  cancel(): void {
    this.#isCancelled = true;
    if (!this.#isRunning) void this.#release();
  }

  async #send(onStage: (stage: Stage) => void): Promise<void> {
    if (this.#reserved?.sent) return;
    for (let isRenewed = false; ; isRenewed = true) {
      if (this.#reserved && this.#steps.now() - this.#reserved.since > LINK_MS) await this.#release();
      if (!this.#reserved) {
        onStage("reserving");
        const { uploadId, upload } = await this.#steps.reserve(this.#input);
        if (!upload) throw new ApiError(502, "UNAVAILABLE", "The API returned no link");
        this.#reserved = { uploadId, request: upload, since: this.#steps.now(), sent: false };
      }
      this.#stopIfCancelled();
      onStage("sending");
      const status = await this.#steps.send(this.#reserved.request);
      // 412: an earlier attempt arrived after all. The link accepts these bytes only, and only once.
      if (status < 300 || status === 412) {
        this.#reserved.sent = true;
        return this.#stopIfCancelled();
      }
      // 403: the link has expired. One new link, because a second refusal has another cause.
      if (status !== 403) throw new ApiError(503, "UNAVAILABLE", "Storage did not accept the file");
      await this.#release();
      if (isRenewed) throw new ApiError(403, "UPLOAD_REFUSED", "Storage refused the file");
    }
  }

  async #complete(): Promise<string> {
    for (const delay of [...BUSY_DELAYS_MS, undefined]) {
      try {
        const { uploadId } = this.#reserved!;
        return (await this.#steps.complete(uploadId)).photo?.photoId ?? uploadId;
      } catch (error) {
        const isBusy = error instanceof ApiError && (error.status === 503 || error.status === 504);
        if (!isBusy || delay === undefined || this.#isCancelled) throw error;
        await this.#steps.wait(delay);
      }
    }
    throw new Error("unreachable");
  }

  #stopIfCancelled(): void {
    if (this.#isCancelled) throw new UploadCancelled();
  }

  /** If this fails, the reservation ends by itself after 20 minutes. */
  async #release(): Promise<void> {
    const uploadId = this.#reserved?.uploadId;
    this.#reserved = undefined;
    if (uploadId) await this.#steps.abort(uploadId).catch(() => undefined);
  }
}
