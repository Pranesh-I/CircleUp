import { ActionKey, type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { captionOf, isStorage, type Limits, photoProblem } from "./rules";
import { type Announcement, PhotoUpload, type Stage, UploadCancelled } from "./upload";

export interface Item {
  id: number; uri: string;
  /** Optional, as it was typed. */
  caption: string;
  /** "unusable" never gets into the album: `problem` says why. "failed" can be tried again. */
  state: "waiting" | "unusable" | "reading" | Stage | "failed" | "added";
  /** Of the transfer, 0 to 1. */
  progress: number;
  problem?: string; error?: unknown;
  /** Once it is added. */
  photoId?: string;
}

/** What the phone does with files. */
export interface Files {
  inspect(uri: string): Promise<{ type?: string; size: number }>;
  /** Lowercase hexadecimal. */
  sha256(uri: string): Promise<string>;
  /** The HTTP status. Rejects without one. */
  put(uri: string, request: Schemas["SignedRequest"], signal: AbortSignal, onProgress: (fraction: number) => void): Promise<number>;
  /** Only copies that belong to this app. */
  remove(uri: string): void;
}

const UNREADABLE = "This file could not be read. Choose it again.";
/** The next photo would fail in the same way. */
const ENDS_ALL = new Set(["NETWORK", "SESSION_EXPIRED", "UNAUTHENTICATED", "FEATURE_DISABLED", "GROUP_NOT_ACTIVE", "NOT_A_MEMBER", "ACCOUNT_NOT_ACTIVE", "STORAGE_UNKNOWN"]);
export const isRunning = (item: Item) => !["waiting", "unusable", "failed", "added"].includes(item.state);
/** While it is being checked it may be in the album already. */
export const canRemove = (item: Item) => item.state !== "checking" && item.state !== "added";

/** The photos that somebody chose, sent one after the other. In memory only. */
export class PhotoQueue {
  readonly #api: ApiClient;
  readonly #files: Files;
  readonly #groupId: string;
  readonly #origin: string;
  readonly #limits: Limits;
  readonly #caption: string;
  readonly #folderId?: string;
  readonly #listeners = new Set<() => void>();
  readonly #uploads = new Map<number, PhotoUpload>();
  /** What the person asked to send. A photo that was chosen later waits until they ask again. */
  readonly #wanted = new Set<number>();
  #state: { items: Item[]; isRunning: boolean } = { items: [], isRunning: false };
  #current?: { id: number; stop: AbortController };
  #lastId = 0;
  #isOpen = true;

  constructor(options: { api: ApiClient; files: Files; groupId: string; origin: string; limits: Limits; /** Only for pictures that are not for the album. */ caption?: string; folderId?: string }) {
    this.#api = options.api;
    this.#files = options.files;
    this.#groupId = options.groupId;
    this.#origin = options.origin;
    this.#limits = options.limits;
    this.#caption = options.caption ?? "";
    this.#folderId = options.folderId;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };
  /** The same object until something changes. */
  readonly snapshot = () => this.#state;

  open(): void {
    this.#isOpen = true;
  }

  /** Stops everything and removes the copies of the photos. */
  close(): void {
    this.#isOpen = false;
    for (const item of this.#state.items) this.#drop(item);
    this.#set({ items: [] });
  }

  async add(uris: string[]): Promise<void> {
    for (const uri of uris) {
      const problem = await this.#files.inspect(uri).then((file) => photoProblem(file, this.#limits), () => UNREADABLE);
      if (!this.#isOpen) this.#files.remove(uri);
      else this.#set({ items: [...this.#state.items, { id: ++this.#lastId, uri, caption: "", state: problem ? "unusable" : "waiting", progress: 0, problem }] });
    }
  }

  /** Until the photo is announced. After that, another attempt sends the same caption. */
  describe(id: number, caption: string): void {
    if (this.#find(id)?.state === "waiting" && !this.#uploads.has(id)) this.#change(id, { caption });
  }

  remove(id: number): void {
    const item = this.#find(id);
    if (!item || !canRemove(item)) return;
    this.#set({ items: this.#state.items.filter((one) => one.id !== id) });
    this.#drop(item);
  }

  /** Also goes on with those that were left when the first one failed. */
  retry(id: number): Promise<void> {
    if (this.#find(id)?.state === "failed") this.#change(id, { state: "waiting", error: undefined });
    return this.#work();
  }

  /** Sends all that are waiting now. Does nothing if it is at work already. */
  start(): Promise<void> {
    if (!this.#state.isRunning) for (const item of this.#state.items) if (item.state === "waiting") this.#wanted.add(item.id);
    return this.#work();
  }

  async #work(): Promise<void> {
    if (this.#state.isRunning) return;
    this.#set({ isRunning: true });
    try {
      for (let next = this.#next(); next; next = this.#next()) if (!(await this.#send(next))) break;
    } finally {
      this.#set({ isRunning: false });
    }
  }

  #next = () => this.#state.items.find((item) => item.state === "waiting" && this.#wanted.has(item.id));
  #find = (id: number) => this.#state.items.find((item) => item.id === id);

  /** False if there is no point in going on with the others. */
  async #send({ id, uri }: Item): Promise<boolean> {
    const stop = new AbortController();
    this.#current = { id, stop };
    this.#change(id, { state: "reading", progress: 0 });
    try {
      let upload = this.#uploads.get(id);
      if (!upload) {
        const input = await this.#announce(uri);
        if (!input || !this.#find(id)) return true; // Unusable, or removed in the meantime.
        upload = new PhotoUpload(this.#steps(id, uri), input);
        this.#uploads.set(id, upload);
      }
      const photoId = await upload.run((stage) => this.#change(id, { state: stage }));
      this.#uploads.delete(id);
      this.#change(id, { state: "added", photoId });
      return true;
    } catch (error) {
      if (error instanceof UploadCancelled) return true;
      this.#change(id, { state: "failed", error });
      return !(error instanceof ApiError && ENDS_ALL.has(error.reason));
    } finally {
      this.#current = undefined;
    }
  }

  /** Reads the file again: what is announced must be what is sent. */
  async #announce(uri: string): Promise<Announcement | undefined> {
    const id = this.#current!.id;
    try {
      const file = await this.#files.inspect(uri);
      const problem = photoProblem(file, this.#limits);
      if (!problem) return { contentType: file.type!, byteSize: String(file.size), sha256: await this.#files.sha256(uri), caption: this.#caption || captionOf(this.#find(id)?.caption ?? ""), ...(this.#folderId && { folderId: this.#folderId }) };
      this.#change(id, { state: "unusable", problem });
    } catch {
      this.#change(id, { state: "unusable", problem: UNREADABLE });
    }
    return undefined;
  }

  #steps(id: number, uri: string) {
    const path = { groupId: this.#groupId };
    return {
      reserve: keyed((body: Announcement, key) => unwrap(this.#api.POST("/v1/groups/{groupId}/uploads", { params: { path, header: withKey(key) }, body }))),
      complete: keyed((uploadId: string, key) => unwrap(this.#api.POST("/v1/groups/{groupId}/uploads/{uploadId}/complete", { params: { path: { ...path, uploadId }, header: withKey(key) } }))),
      abort: keyed((uploadId: string, key) => unwrap(this.#api.DELETE("/v1/groups/{groupId}/uploads/{uploadId}", { params: { path: { ...path, uploadId }, header: withKey(key) } }))),
      send: async (request: Schemas["SignedRequest"]) => {
        // Not ambiguous: nothing was sent, so the space is given back.
        if (request.method !== "PUT" || !isStorage(request.url, this.#origin)) throw new ApiError(400, "STORAGE_UNKNOWN", "Not the configured storage");
        try {
          return await this.#files.put(uri, request, this.#current!.stop.signal, (progress) => this.#change(id, { progress }));
        } catch {
          throw new ApiError(0, "NETWORK", "The transfer was interrupted"); // Not the error itself: its text could contain the address.
        }
      },
      wait: (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
      now: () => Date.now(), // Not performance.now(), which stands still while the phone sleeps.
    };
  }

  #drop(item: Item): void {
    this.#uploads.get(item.id)?.cancel();
    this.#uploads.delete(item.id);
    if (this.#current?.id === item.id) this.#current.stop.abort();
    this.#files.remove(item.uri);
  }

  #change(id: number, part: Partial<Item>): void {
    if (this.#find(id)) this.#set({ items: this.#state.items.map((item) => (item.id === id ? { ...item, ...part } : item)) });
  }

  #set(part: Partial<{ items: Item[]; isRunning: boolean }>): void {
    this.#state = { ...this.#state, ...part };
    for (const listener of this.#listeners) listener();
  }
}

/** One kind of write for one photo. A repeat after an unclear outcome sends the same idempotency key. */
function keyed<Input, Output>(perform: (input: Input, key: string) => Promise<Output>) {
  const key = new ActionKey();
  return async (input: Input): Promise<Output> => {
    try {
      const output = await perform(input, key.for(input));
      key.settle();
      return output;
    } catch (error) {
      key.settle(error);
      throw error;
    }
  };
}
