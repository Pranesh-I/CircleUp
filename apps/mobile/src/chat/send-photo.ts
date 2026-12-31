import type { ApiClient } from "@/lib/api/client";
import { type Files, type Item, PhotoQueue } from "@/photos/queue";
import type { Limits } from "@/photos/rules";

/** This file can never be sent. Its text says why. */
export class UnusablePhoto extends Error {}

/** Puts the photos of a conversation into the album, one at a time. Another attempt with the same photo continues it. */
export class ChatPhotos {
  readonly #queue: PhotoQueue;
  readonly #ids = new Map<string, number>();

  constructor(options: { api: ApiClient; files: Files; groupId: string; origin: string; limits: Limits }) {
    this.#queue = new PhotoQueue(options);
  }

  /** Answers with the ID of the photo. */
  async send(uri: string, onProgress: (fraction: number) => void): Promise<string> {
    const stop = this.#queue.subscribe(() => { const item = this.#find(uri); if (item?.state === "sending") onProgress(item.progress); });
    try {
      if (this.#find(uri)?.state === "failed") await this.#queue.retry(this.#ids.get(uri)!);
      else {
        await this.#queue.add([uri]);
        const added = this.#queue.snapshot().items.at(-1);
        if (added) this.#ids.set(uri, added.id);
        await this.#queue.start();
      }
      const item = this.#find(uri);
      if (item?.photoId) return item.photoId;
      throw item?.error ?? new UnusablePhoto(item?.problem ?? "The photo was not sent.");
    } finally {
      stop();
    }
  }

  open(): void {
    this.#queue.open();
  }

  /** Stops everything and removes the copies of the photos. */
  close(): void {
    this.#queue.close();
    this.#ids.clear();
  }

  #find = (uri: string): Item | undefined => this.#queue.snapshot().items.find((item) => item.id === this.#ids.get(uri));
}
