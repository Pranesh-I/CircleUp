import { beforeEach, expect, it, vi } from "vitest";
import { changePicture, setPicture, UnusablePicture } from "@/groups/change-picture";
import { createApiClient } from "@/lib/api/client";
import type { Files } from "@/photos/queue";

const ORIGIN = "http://localhost:9480";
const OWN = "circleup:group-picture";
let sent: { call: string; body?: Record<string, string> }[];
let group: Record<string, string>;
let captions: Record<string, string>;
let notReady: number;
let patch: [status: number, reason: string] | undefined;
let files: { [K in keyof Files]: ReturnType<typeof vi.fn<Files[K]>> };
const wait = vi.fn(async () => {});

const api = createApiClient({
  baseUrl: "https://api.test",
  fetch: async (request) => {
    const path = new URL(request.url).pathname.replace("/v1/groups/g", "");
    const call = `${request.method} ${path}`;
    const text = await request.text();
    if (request.method !== "GET") sent.push({ call, ...(text && { body: JSON.parse(text) }) });
    const refuse = (status: number, reason: string) => Response.json({ error: { reason, message: "No" } }, { status });
    const signed = { method: "GET", url: `${ORIGIN}/x`, headers: {} };
    if (call === "GET ") return Response.json({ group });
    if (call === "GET /rules") return Response.json({ rules: {} });
    if (call === "POST /uploads") return Response.json({ uploadId: "u", upload: { ...signed, method: "PUT" } });
    if (call === "POST /uploads/u/complete") return Response.json({ photo: { photoId: "new" } });
    if (path.endsWith("/download-url")) return notReady-- > 0 ? refuse(422, "FAILED_PRECONDITION") : Response.json({ download: signed });
    if (call === "PATCH ") return patch ? refuse(...patch) : Response.json({ group });
    if (request.method === "GET") return Response.json({ photo: { caption: captions[path.split("/")[2]!] } });
    return Response.json({});
  },
});
const options = () => ({ api, files, origin: ORIGIN, groupId: "g", part: "picturePhotoId" as const, wait });
const calls = () => sent.map((one) => one.call);

beforeEach(() => {
  sent = [];
  group = { groupId: "g", status: "GROUP_STATUS_ACTIVE", version: "7", picturePhotoId: "" };
  captions = {};
  notReady = 0;
  patch = undefined;
  wait.mockClear();
  files = {
    inspect: vi.fn<Files["inspect"]>(async () => ({ size: 100, type: "image/jpeg" })), sha256: vi.fn<Files["sha256"]>(async () => "sum"),
    put: vi.fn<Files["put"]>(async () => 200), remove: vi.fn<Files["remove"]>(),
  };
});

it("sends the picture, waits for its small one, and uses it with the present version of the group", async () => {
  notReady = 2;
  await changePicture("a", options());
  expect(sent[0]!.body).toMatchObject({ caption: OWN });
  expect(wait).toHaveBeenCalledTimes(2);
  expect(sent.at(-1)).toEqual({ call: "PATCH ", body: { expectedVersion: "7", picturePhotoId: "new" } });
  expect(files.remove).toHaveBeenCalledWith("a");
});

it("deletes the picture before only if it was added in the same way", async () => {
  group.picturePhotoId = "old";
  captions.old = "";
  await changePicture("a", options());
  expect(calls()).not.toContain("DELETE /photos/old");
  captions.old = OWN;
  await setPicture("", options());
  expect(calls().slice(-2)).toEqual(["PATCH ", "DELETE /photos/old"]);
});

it("leaves nothing behind when the group refuses the picture", async () => {
  patch = [409, "STALE_VERSION"];
  await expect(changePicture("a", options())).rejects.toMatchObject({ reason: "STALE_VERSION" });
  expect(calls().at(-1)).toBe("DELETE /photos/new");
});

it("says why a file cannot be used, and that a group is not active, before sending anything", async () => {
  files.inspect.mockResolvedValue({ size: 100, type: undefined });
  await expect(changePicture("a", options())).rejects.toBeInstanceOf(UnusablePicture);
  group.status = "GROUP_STATUS_SUSPENDED";
  await expect(changePicture("b", options())).rejects.toMatchObject({ reason: "GROUP_NOT_ACTIVE" });
  expect(sent).toEqual([]);
  expect(files.remove.mock.calls).toEqual([["a"], ["b"]]);
});
