import { beforeEach, expect, it, vi } from "vitest";
import { ChatPhotos, UnusablePhoto } from "@/chat/send-photo";
import { createApiClient } from "@/lib/api/client";
import type { Files } from "@/photos/queue";

let calls: string[];
let refusals: string[];
let files: Files;
let photos: ChatPhotos;
const api = createApiClient({
  baseUrl: "https://api.test",
  fetch: async (request) => {
    const path = new URL(request.url).pathname;
    calls.push(`${request.method} ${path.split("/").slice(4).join("/")}`);
    if (path.endsWith("/complete")) return Response.json({ photo: { photoId: "p1" } });
    const reason = refusals.shift();
    if (reason) return Response.json({ error: { reason, message: "No" } }, { status: 409 });
    return Response.json({ uploadId: "u1", upload: { method: "PUT", url: "https://photos.test/1", headers: {} } });
  },
});

beforeEach(() => {
  calls = [];
  refusals = [];
  files = {
    inspect: async (uri) => ({ size: 100, type: uri.endsWith("heic") ? undefined : "image/jpeg" }), sha256: async () => "sum",
    put: async (_, __, ___, onProgress) => { onProgress(0.5); return 200; }, remove: vi.fn<Files["remove"]>(),
  };
  photos = new ChatPhotos({ api, files, groupId: "g", origin: "https://photos.test", limits: { types: ["image/jpeg"], bytes: 1000 } });
});

it("a photo goes into the album and answers with its ID", async () => {
  const progress: number[] = [];
  expect(await photos.send("a.jpg", (fraction) => progress.push(fraction))).toBe("p1");
  expect(progress).toContain(0.5);
  expect(calls).toEqual(["POST uploads", "POST uploads/u1/complete"]);
});

it("what was refused can be sent again", async () => {
  refusals = ["STORAGE_QUOTA_EXCEEDED"];
  await expect(photos.send("a.jpg", () => undefined)).rejects.toMatchObject({ reason: "STORAGE_QUOTA_EXCEEDED" });
  expect(await photos.send("a.jpg", () => undefined)).toBe("p1");
});

it("a file that is no photo says why, and is never announced", async () => {
  await expect(photos.send("a.heic", () => undefined)).rejects.toThrow(UnusablePhoto);
  await expect(photos.send("a.heic", () => undefined)).rejects.toThrow("Choose a JPEG picture.");
  expect(calls).toEqual([]);
});

it("the copies are removed at the end", async () => {
  await photos.send("a.jpg", () => undefined);
  photos.close();
  expect(files.remove).toHaveBeenCalledWith("a.jpg");
});
