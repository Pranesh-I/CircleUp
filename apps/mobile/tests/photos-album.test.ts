import { beforeEach, describe, expect, it } from "vitest";
import { createApiClient, type Schemas } from "@/lib/api/client";
import { deletePhoto, describePhoto, fileName, loadAlbum, loadLimits, loadPhoto, photoLink } from "@/photos/load";

type Answer = object | [status: number, reason: string];
const ORIGIN = "http://localhost:9480";
let answers: Record<string, Answer>;
let sent: { method: string; path: string; body: string; key: string | null }[];
const api = createApiClient({
  baseUrl: "https://api.test",
  fetch: async (request) => {
    const url = new URL(request.url);
    if (request.method !== "GET") sent.push({ method: request.method, path: url.pathname, body: await request.text(), key: request.headers.get("Idempotency-Key") });
    const token = url.searchParams.get("pageToken");
    const answer = answers[(request.method === "DELETE" ? "DELETE " : "") + url.pathname + (token ? `?${token}` : "")] ?? [404, "NOT_FOUND"];
    return Array.isArray(answer) ? Response.json({ error: { reason: answer[1], message: "No" } }, { status: answer[0] }) : Response.json(answer);
  },
});
const photo: Schemas["Photo"] = {
  photoId: "0a1b2c3d-4e5f", groupId: "g", uploaderAccountId: "r", status: "PHOTO_STATUS_READY", contentType: "image/jpeg", byteSize: "5", width: 4, height: 3, thumbnailReady: true, caption: "", folderId: "",
};
const LINK = "/v1/groups/g/photos/p/download-url";

beforeEach(() => {
  sent = [];
  answers = {
    "/v1/groups/g": { group: { groupId: "g", ownerAccountId: "o", status: "GROUP_STATUS_ACTIVE" } }, "/v1/me": { account: { accountId: "r" } },
    "/v1/groups/g/photos": { photos: [photo], nextPageToken: "2" }, "/v1/groups/g/photos?2": { photos: [{ ...photo, photoId: "second" }], nextPageToken: "" },
    "/v1/groups/g/photos/p": { photo },
    "/v1/groups/g/folders": { folders: [{ folderId: "f", groupId: "g", name: "Goa", creatorAccountId: "o", photoCount: 1 }] },
    "/v1/groups/g/storage": { usedBytes: "900", reservedBytes: "100", limitBytes: "1000" },
    "/v1/groups/g/rules": { rules: { acceptedImageTypes: ["IMAGE_TYPE_PNG"], maximumImageBytes: "77" } },
    "/v1/profiles": { profiles: [{ accountId: "r", displayName: "Ravi" }] },
    [LINK]: { download: { method: "GET", url: `${ORIGIN}/circleup-media/photos/p?X-Amz-Signature=secret`, headers: {} } },
  };
});

describe("the album", () => {
  it("has the photos, who added them, and the space with running uploads", async () => {
    expect(await loadAlbum(api, "g", 1)).toMatchObject({ isActive: true, album: { photos: [{ photoId: photo.photoId }], hasMore: true, names: { r: "Ravi" }, used: 1000, limit: 1000 } });
    expect((await loadAlbum(api, "g", 2)).album).toMatchObject({ photos: [{ photoId: "second" }, { photoId: photo.photoId }], hasMore: false });
  });

  it("leaves out the pictures of the group itself", async () => {
    answers["/v1/groups/g/photos"] = { photos: [{ ...photo, photoId: "banner", caption: "circleup:group-picture" }, photo], nextPageToken: "" };
    expect((await loadAlbum(api, "g", 1)).album).toMatchObject({ photos: [{ photoId: photo.photoId }] });
  });

  it.each(["FEATURE_DISABLED", "GROUP_NOT_ACTIVE"])("explains %s", async (reason) => {
    answers["/v1/groups/g/photos"] = [409, reason];
    expect((await loadAlbum(api, "g", 1)).album).toBe(reason);
  });

  it("does not hide other failures", async () => {
    answers["/v1/groups/g/photos"] = [403, "NOT_A_MEMBER"];
    await expect(loadAlbum(api, "g", 1)).rejects.toMatchObject({ reason: "NOT_A_MEMBER" });
  });
});

it("takes the group's rules for new photos, and the approved ones if they are unavailable", async () => {
  expect(await loadLimits(api, "g")).toEqual({ isActive: true, limits: { types: ["image/png"], bytes: 77 } });
  answers["/v1/groups/g/rules"] = [503, "UNAVAILABLE"];
  expect((await loadLimits(api, "g")).limits.bytes).toBe(10_000_000);
});

describe("one photo", () => {
  it("names who added it, also if the name is unknown", async () => {
    expect((await loadPhoto(api, "g", "p")).uploader).toBe("Ravi");
    answers["/v1/profiles"] = { profiles: [] };
    expect((await loadPhoto(api, "g", "p")).uploader).toBe("Unknown member");
    expect([describePhoto(photo, "Ravi"), describePhoto({ ...photo, caption: "Lake" }, "Ravi")]).toEqual(["Photo by Ravi", "Lake"]);
  });

  it.each([["r", true], ["o", true], ["other", false]])("can be deleted by who added it and by the owner: %s, %s", async (accountId, canDelete) => {
    answers["/v1/me"] = { account: { accountId } };
    expect((await loadPhoto(api, "g", "p")).canDelete).toBe(canDelete);
  });

  it("is deleted, also if it is already gone", async () => {
    answers["DELETE /v1/groups/g/photos/p"] = {};
    await deletePhoto(api, "g", "p", "key");
    expect(sent).toEqual([{ method: "DELETE", path: "/v1/groups/g/photos/p", body: "", key: "key" }]);
    answers["DELETE /v1/groups/g/photos/p"] = [404, "NOT_FOUND"];
    await expect(deletePhoto(api, "g", "p", "key")).resolves.toBeUndefined();
  });

  it.each([[403, "NOT_A_MEMBER"], [403, "PERMISSION_DENIED"], [503, "UNAVAILABLE"]])("is not reported as deleted after %s %s", async (status, reason) => {
    answers["DELETE /v1/groups/g/photos/p"] = [status, reason];
    await expect(deletePhoto(api, "g", "p", "key")).rejects.toMatchObject({ reason });
  });

  it("is saved under a name that says nothing about it, and only as a picture", () => {
    expect(fileName(photo)).toBe("circleup-0a1b2c3d.jpg");
    expect(fileName({ ...photo, photoId: "../../x", contentType: "image/webp" })).toBe("circleup-x.webp");
    expect(fileName({ ...photo, contentType: "text/html" })).toBeUndefined();
  });
});

describe("the link to a picture", () => {
  const link = (origin = ORIGIN) => photoLink(api, origin, { groupId: "g", photoId: "p", variant: "PHOTO_VARIANT_THUMBNAIL" }, "key");

  it("is asked for the right size", async () => {
    expect(await link()).toBe(`${ORIGIN}/circleup-media/photos/p?X-Amz-Signature=secret`);
    expect(sent).toEqual([{ method: "POST", path: LINK, body: '{"variant":"PHOTO_VARIANT_THUMBNAIL"}', key: "key" }]);
  });

  it.each(["https://evil.test/p", `${ORIGIN}@evil.test/p`, "http://localhost:9481/p"])("is refused if it leads to %s, without repeating the address", async (url) => {
    answers[LINK] = { download: { method: "GET", url, headers: {} } };
    const error = await link().catch((failure: Error) => failure);
    expect(error).toMatchObject({ reason: "STORAGE_UNKNOWN" });
    expect(String((error as Error).message)).not.toContain(url);
  });

  it("is refused without a configured storage", async () => expect(link("")).rejects.toMatchObject({ reason: "STORAGE_UNKNOWN" }));
});

describe("folders", () => {
  it("can be changed by whoever created them and by the owner, and photos by whoever added them", async () => {
    const mine = (await loadAlbum(api, "g", 1)).album;
    expect(mine).toMatchObject({ folders: [{ folderId: "f", name: "Goa", photoCount: 1, canChange: false }], movable: [photo.photoId] });
    answers["/v1/me"] = { account: { accountId: "o" } };
    expect((await loadAlbum(api, "g", 1)).album).toMatchObject({ folders: [{ canChange: true }], movable: [photo.photoId] });
  });
  it("shows all photos when the open folder was deleted", async () => {
    const asked: (string | null)[] = [];
    const gone = createApiClient({ baseUrl: "https://api.test", fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/photos")) asked.push(url.searchParams.get("folderId"));
      return url.searchParams.has("folderId") ? Response.json({ error: { reason: "NOT_FOUND", message: "No" } }, { status: 404 }) : Response.json(answers[url.pathname]);
    } });
    expect((await loadAlbum(gone, "g", 1, "f")).album).toMatchObject({ photos: [{ photoId: photo.photoId }] });
    expect(asked).toEqual(["f", null]);
  });
});
