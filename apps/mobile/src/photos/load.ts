import { closedReason, somePages } from "@/expenses/pages";
import { type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { loadNames, UNKNOWN } from "@/lib/people";
import { GROUP_PICTURE, isStorage, type Limits, limitsOf } from "./rules";

/** Whether photos can be added now, and which. */
export async function loadLimits(api: ApiClient, groupId: string): Promise<{ isActive: boolean; limits: Limits }> {
  const inGroup = { params: { path: { groupId } } };
  const [{ group }, rules] = await Promise.all([
    unwrap(api.GET("/v1/groups/{groupId}", inGroup)),
    // Media applies the rules itself.
    unwrap(api.GET("/v1/groups/{groupId}/rules", inGroup)).then((answer) => answer.rules, () => undefined),
  ]);
  if (!group) throw new Error("the API returned no group");
  return { isActive: group.status === "GROUP_STATUS_ACTIVE", limits: limitsOf(rules) };
}

/** Why the photos of a group cannot be opened, and other explanations for looking at them. */
export const VIEWING: Record<string, string> = {
  FEATURE_DISABLED: "Photos are switched off for this group.",
  GROUP_NOT_ACTIVE: "The photos of this group cannot be opened in its current state.",
  NOT_A_MEMBER: "You are no longer a member of this group, so you cannot see its photos.",
  STORAGE_UNKNOWN: "Photos are not set up correctly here, so nothing was loaded. Contact support.",
};

/** `canChange`: for whoever created it, and the owner of the group. Media checks that again. */
export interface AlbumFolder { folderId: string; name: string; photoCount: number; canChange: boolean }

/** The newest photos of the group or of one folder, the newest at the end as in a chat, and the space they use. Without the pictures of the group itself. If the folder was deleted, all photos are there. */
export async function loadAlbum(api: ApiClient, groupId: string, pages: number, folderId?: string): Promise<{ isActive: boolean; album: Album | "FEATURE_DISABLED" | "GROUP_NOT_ACTIVE" }> {
  const inGroup = { path: { groupId } };
  const [{ account }, { group }, album] = await Promise.all([
    unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup })),
    Promise.all([
      somePages(pages, async (pageToken) => {
        const list = await unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { ...inGroup, query: { pageSize: 24, pageToken, folderId } } }));
        return { items: list.photos, next: list.nextPageToken };
      }),
      unwrap(api.GET("/v1/groups/{groupId}/storage", { params: inGroup })),
      unwrap(api.GET("/v1/groups/{groupId}/folders", { params: inGroup })),
    ]).then(async ([{ items: photos, next }, storage, { folders }]) => ({
      photos: photos.filter((photo) => photo.caption !== GROUP_PICTURE).reverse(), hasMore: !!next, names: await loadNames(api, photos.map((photo) => photo.uploaderAccountId)),
      // Space that running uploads hold counts as used, as it does for the next upload.
      used: Number(storage.usedBytes) + Number(storage.reservedBytes), limit: Number(storage.limitBytes), folders,
    })).catch((error: unknown) => {
      const reason = closedReason(error);
      if (reason) return reason;
      if (folderId && error instanceof ApiError && error.reason === "NOT_FOUND") return undefined;
      throw error;
    }),
  ]);
  if (!account || !group) throw new Error("the API returned no group or account");
  if (!album) return loadAlbum(api, groupId, pages);
  const isActive = group.status === "GROUP_STATUS_ACTIVE";
  if (typeof album === "string") return { isActive, album };
  const me = account.accountId;
  const isOwner = group.ownerAccountId === me;
  return { isActive, album: {
    ...album, folders: album.folders.map(({ folderId, name, photoCount, creatorAccountId }) => ({ folderId, name, photoCount, canChange: isOwner || creatorAccountId === me })),
    movable: album.photos.filter((photo) => isOwner || photo.uploaderAccountId === me).map(({ photoId }) => photoId),
  } };
}

/** `movable`: the photos that this person may put into a folder. */
export interface Album { photos: Schemas["Photo"][]; hasMore: boolean; names: Record<string, string>; used: number; limit: number; folders: AlbumFolder[]; movable: string[] }

/** One photo, who added it, and whether this person may delete it. Media checks that again. */
export async function loadPhoto(api: ApiClient, groupId: string, photoId: string) {
  const [{ account }, { group }, { photo }] = await Promise.all([
    unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
    unwrap(api.GET("/v1/groups/{groupId}/photos/{photoId}", { params: { path: { groupId, photoId } } })),
  ]);
  if (!account || !group || !photo) throw new Error("the API returned no photo, group or account");
  return {
    photo, uploader: (await loadNames(api, [photo.uploaderAccountId]))[photo.uploaderAccountId] || UNKNOWN,
    isMine: photo.uploaderAccountId === account.accountId,
    canDelete: photo.uploaderAccountId === account.accountId || group.ownerAccountId === account.accountId,
  };
}

export async function deletePhoto(api: ApiClient, groupId: string, photoId: string, key: string): Promise<void> {
  try {
    await unwrap(api.DELETE("/v1/groups/{groupId}/photos/{photoId}", { params: { path: { groupId, photoId }, header: withKey(key) } }));
  } catch (error) {
    // Already gone, for example after a lost answer.
    if (!(error instanceof ApiError && error.status === 404 && error.reason === "NOT_FOUND")) throw error;
  }
}

export type Variant = "PHOTO_VARIANT_ORIGINAL" | "PHOTO_VARIANT_THUMBNAIL";

/** The address of one picture. It works for 60 seconds: ask right before using it, and never store or log it. */
export async function photoLink(api: ApiClient, origin: string, photo: { groupId: string; photoId: string; variant: Variant }, key: string): Promise<string> {
  const { groupId, photoId, variant } = photo;
  const { download } = await unwrap(api.POST("/v1/groups/{groupId}/photos/{photoId}/download-url", { params: { path: { groupId, photoId }, header: withKey(key) }, body: { variant } }));
  if (!download || download.method !== "GET" || !isStorage(download.url, origin)) throw new ApiError(400, "STORAGE_UNKNOWN", "Not the configured storage");
  return download.url;
}

export const describePhoto = (photo: Schemas["Photo"], uploader: string) => photo.caption || `Photo by ${uploader}`;

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
/** Undefined for a type that this app does not know: the phone could not file it as a picture. */
export function fileName({ photoId, contentType }: Schemas["Photo"]): string | undefined {
  const extension = EXTENSIONS[contentType];
  return extension && `circleup-${photoId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8)}.${extension}`;
}
