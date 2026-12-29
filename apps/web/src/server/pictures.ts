import "server-only";
import type { PictureRef } from "@/components/group-picture";
import type { Schemas } from "@/lib/api/client";
import { config } from "./config";

/** The photos that the owner chose for the group. None where photos are not set up. An older server does not know them. */
export function picturesOf({ groupId, picturePhotoId, bannerPhotoId }: Schemas["Group"]): { picture?: PictureRef; banner?: PictureRef } {
  const refer = (photoId: string | undefined) => (photoId && config().storageOrigin ? { groupId, photoId } : undefined);
  return { picture: refer(picturePhotoId), banner: refer(bannerPhotoId) };
}
