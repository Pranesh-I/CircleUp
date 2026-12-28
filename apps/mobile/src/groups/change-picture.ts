import { ActionKey, type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { deletePhoto, loadLimits, photoLink } from "@/photos/load";
import { type Files, type Item, PhotoQueue } from "@/photos/queue";
import { GROUP_PICTURE } from "@/photos/rules";

export type Part = "picturePhotoId" | "bannerPhotoId";
const READY = { tries: 15, everyMs: 1_000 };
const newKey = () => new ActionKey().for(null);

/** Why a file cannot be used, in words for the person. */
export class UnusablePicture extends Error {}

interface Options {
  api: ApiClient; files: Files; origin: string; groupId: string; part: Part;
  onChange?: (item: Item) => void;
  wait?: (milliseconds: number) => Promise<void>;
}

/** Sends a picture from this phone and shows it at once as the group's photo or banner. It does not appear in the album. */
export async function changePicture(uri: string, options: Options): Promise<void> {
  const { api, files, origin, groupId, onChange, wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) } = options;
  let photoId: string;
  try {
    const { isActive, limits } = await loadLimits(api, groupId);
    if (!isActive) throw new ApiError(422, "GROUP_NOT_ACTIVE", "The group is not active");
    const queue = new PhotoQueue({ api, files, groupId, origin, limits, caption: GROUP_PICTURE });
    const stop = queue.subscribe(() => { const [item] = queue.snapshot().items; if (item) onChange?.(item); });
    try {
      await queue.add([uri]);
      await queue.start();
      const [item] = queue.snapshot().items;
      if (item?.problem) throw new UnusablePicture(item.problem);
      if (!item?.photoId) throw item?.error ?? new ApiError(0, "NETWORK", "The picture was not sent");
      ({ photoId } = item);
    } finally {
      stop();
    }
  } finally {
    files.remove(uri);
  }
  // The small picture is made after the upload. Without it the group would show nothing for a moment.
  for (let i = 0; i < READY.tries; i += 1) {
    if (await photoLink(api, origin, { groupId, photoId, variant: "PHOTO_VARIANT_THUMBNAIL" }, newKey()).then(() => true, () => false)) break;
    await wait(READY.everyMs);
  }
  await setPicture(photoId, options);
}

/** Empty removes the picture. The one before is deleted only if it was added in this way, never a photo of the album. */
export async function setPicture(photoId: string, { api, groupId, part }: Pick<Options, "api" | "groupId" | "part">): Promise<void> {
  const discard = (id: string) => deletePhoto(api, groupId, id, newKey()).catch(() => undefined);
  let before: string | undefined;
  try {
    // Read now: the group may have changed while the picture was on its way.
    const { group } = await unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }));
    if (!group) throw new Error("the API returned no group");
    before = group[part];
    const body: Schemas["UpdateGroupBody"] = { expectedVersion: group.version, [part]: photoId };
    await unwrap(api.PATCH("/v1/groups/{groupId}", { params: { path: { groupId }, header: withKey(newKey()) }, body }));
  } catch (error) {
    if (photoId && error instanceof ApiError && !error.isAmbiguous) await discard(photoId);
    throw error;
  }
  if (!before || before === photoId) return;
  const old = await unwrap(api.GET("/v1/groups/{groupId}/photos/{photoId}", { params: { path: { groupId, photoId: before } } })).then(({ photo }) => photo, () => undefined);
  if (old?.caption === GROUP_PICTURE) await discard(before);
}
