import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "@/lib/api/client";
import { type Files, PhotoQueue } from "@/photos/queue";

const ORIGIN = "http://localhost:9480";
type Refusal = [status: number, reason: string];
let requests: { call: string; key: string | null; body?: Record<string, string> }[];
let refusals: Record<string, Refusal[]>;
let address: string;
let files: { [K in keyof Files]: ReturnType<typeof vi.fn<Files[K]>> };
let queue: PhotoQueue;

const api = createApiClient({
  baseUrl: "https://api.test",
  fetch: async (request) => {
    const path = new URL(request.url).pathname;
    const name = request.method === "DELETE" ? "abort" : path.endsWith("/complete") ? "complete" : "reserve";
    const text = await request.text();
    requests.push({ call: name === "reserve" ? name : `${name} ${path.split("/")[5]}`, key: request.headers.get("Idempotency-Key"), ...(text && { body: JSON.parse(text) }) });
    const refusal = refusals[name]?.shift();
    if (refusal) return Response.json({ error: { reason: refusal[1], message: "No" } }, { status: refusal[0] });
    const number = requests.filter((one) => one.call === "reserve").length;
    return Response.json(name === "reserve" ? { uploadId: `u${number}`, upload: { method: "PUT", url: `${address}/${number}?X-Amz-Signature=secret`, headers: { "content-type": "image/jpeg" } } } : {});
  },
});
const calls = () => requests.map((one) => one.call);
const states = () => queue.snapshot().items.map((item) => item.state);
const item = (index = 0) => queue.snapshot().items[index]!;

beforeEach(() => {
  requests = [];
  refusals = {};
  address = `${ORIGIN}/circleup-media`;
  files = {
    inspect: vi.fn<Files["inspect"]>(async (uri) => ({ size: 100, type: uri.endsWith("heic") ? undefined : "image/jpeg" })), sha256: vi.fn<Files["sha256"]>(async (uri) => `sum of ${uri}`),
    put: vi.fn<Files["put"]>(async (_, __, ___, onProgress) => { onProgress(1); return 200; }), remove: vi.fn<Files["remove"]>(),
  };
  queue = new PhotoQueue({ api, files, groupId: "g", origin: ORIGIN, limits: { types: ["image/jpeg"], bytes: 1000 } });
});

describe("several photos", () => {
  it("go one after the other, each with its checksum and without a caption", async () => {
    await queue.add(["a", "b"]);
    expect(requests).toEqual([]);
    await queue.start();
    expect(states()).toEqual(["added", "added"]);
    expect(calls()).toEqual(["reserve", "complete u1", "reserve", "complete u2"]);
    expect(requests[0]!.body).toEqual({ contentType: "image/jpeg", byteSize: "100", sha256: "sum of a", caption: "" });
    expect(new Set(requests.map((one) => one.key)).size).toBe(4);
  });

  it("go into the folder that was open", async () => {
    queue = new PhotoQueue({ api, files, groupId: "g", folderId: "f", origin: ORIGIN, limits: { types: ["image/jpeg"], bytes: 1000 } });
    await queue.add(["a"]);
    await queue.start();
    expect(requests[0]!.body).toMatchObject({ folderId: "f" });
  });

  it("take an optional caption each, until they are announced", async () => {
    refusals.reserve = [[409, "FEATURE_DISABLED"]];
    await queue.add(["a", "b", "c"]);
    queue.describe(1, "  At the lake ");
    queue.describe(3, "circleup:group-picture"); // The mark of a group's own picture would hide it.
    await queue.start();
    queue.describe(1, "Too late");
    queue.describe(2, "Still possible");
    await queue.retry(1);
    expect(states()).toEqual(["added", "added", "added"]);
    expect(requests.filter((one) => one.call === "reserve").map((one) => one.body!.caption)).toEqual(["At the lake", "At the lake", "Still possible", ""]);
  });

  it("are refused before anything is sent if the type is wrong or a file cannot be read", async () => {
    files.inspect.mockRejectedValueOnce(new Error("gone"));
    await queue.add(["lost", "x.heic", "ok"]);
    await queue.start();
    expect(queue.snapshot().items.map((one) => one.problem)).toEqual(["This file could not be read. Choose it again.", "Choose a JPEG picture.", undefined]);
    expect(states()).toEqual(["unusable", "unusable", "added"]);
    expect(calls()).toEqual(["reserve", "complete u1"]);
  });

  it("go on after one that is refused for itself", async () => {
    refusals.reserve = [[429, "STORAGE_QUOTA_EXCEEDED"]];
    await queue.add(["big", "small"]);
    await queue.start();
    expect(states()).toEqual(["failed", "added"]);
    expect(item().error).toMatchObject({ reason: "STORAGE_QUOTA_EXCEEDED" });
  });

  it.each<Refusal>([[409, "FEATURE_DISABLED"], [409, "GROUP_NOT_ACTIVE"], [403, "NOT_A_MEMBER"]])("stop after %i %s, and go on when that is tried again", async (status, reason) => {
    refusals.reserve = [[status, reason]];
    await queue.add(["a", "b"]);
    await queue.start();
    expect(states()).toEqual(["failed", "waiting"]);
    await queue.add(["later"]); // Nobody asked to send this one yet.
    await queue.retry(1);
    expect(states()).toEqual(["added", "added", "waiting"]);
  });
});

describe("the signed address", () => {
  it("is used with exactly the signed headers", async () => {
    await queue.add(["a"]);
    await queue.start();
    expect(files.put.mock.calls[0]!.slice(0, 2)).toEqual(["a", { method: "PUT", url: `${ORIGIN}/circleup-media/1?X-Amz-Signature=secret`, headers: { "content-type": "image/jpeg" } }]);
  });

  it("is refused anywhere else, and the space is given back", async () => {
    address = "https://evil.test";
    await queue.add(["a", "b"]);
    await queue.start();
    expect(files.put).not.toHaveBeenCalled();
    expect(item().error).toMatchObject({ reason: "STORAGE_UNKNOWN" });
    expect(calls()).toEqual(["reserve", "abort u1"]);
    expect(states()).toEqual(["failed", "waiting"]);
  });

  it("never gets into an error", async () => {
    files.put.mockRejectedValueOnce(new Error(`failed: ${ORIGIN}/1?X-Amz-Signature=secret`));
    await queue.add(["a"]);
    await queue.start();
    expect(item().error).toMatchObject({ reason: "NETWORK" });
    expect(String((item().error as Error).stack)).not.toContain("secret");
  });
});

it("tries again where it stopped, without a second photo", async () => {
  files.put.mockRejectedValueOnce(new Error("offline"));
  await queue.add(["a"]);
  await queue.start();
  expect(states()).toEqual(["failed"]);
  await queue.retry(1);
  expect(states()).toEqual(["added"]);
  expect(calls()).toEqual(["reserve", "complete u1"]);
});

it("repeats a request with an unclear outcome with the same key", async () => {
  refusals.reserve = [[504, "DEADLINE_EXCEEDED"]];
  await queue.add(["a"]);
  await queue.start();
  await queue.retry(1);
  expect(calls()).toEqual(["reserve", "reserve", "complete u2"]);
  expect(requests[0]!.key).toBe(requests[1]!.key);
});

it("does not start twice", async () => {
  await queue.add(["a"]);
  await Promise.all([queue.start(), queue.start()]);
  expect(calls()).toEqual(["reserve", "complete u1"]);
});

describe("stopping", () => {
  const hang = () => files.put.mockImplementationOnce((_, __, signal) => new Promise((_resolve, reject) => { signal.addEventListener("abort", () => reject(new Error("aborted"))); }));

  it("one photo ends its transfer, gives the space back and goes on with the next", async () => {
    hang();
    await queue.add(["a", "b"]);
    const done = queue.start();
    await vi.waitFor(() => expect(item().state).toBe("sending"));
    queue.remove(1);
    await done;
    expect(states()).toEqual(["added"]);
    expect(calls()).toEqual(["reserve", "abort u1", "reserve", "complete u2"]);
    expect(files.remove).toHaveBeenCalledWith("a");
  });

  it("the page ends everything and leaves no copies", async () => {
    hang();
    await queue.add(["a", "b"]);
    const done = queue.start();
    await vi.waitFor(() => expect(item().state).toBe("sending"));
    queue.close();
    await done;
    expect(calls()).toEqual(["reserve", "abort u1"]);
    await queue.add(["late"]);
    expect(queue.snapshot()).toEqual({ items: [], isRunning: false });
    expect(files.remove.mock.calls).toEqual([["a"], ["b"], ["late"]]);
  });

  it("is not possible while a photo is being checked: it may be in the album already", async () => {
    await queue.add(["a"]);
    queue.subscribe(() => { if (item().state === "checking") queue.remove(1); });
    await queue.start();
    expect(states()).toEqual(["added"]);
  });
});
