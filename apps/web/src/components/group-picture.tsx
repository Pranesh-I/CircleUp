"use client";

import { useSignedImage } from "./use-signed-image";

export interface PictureRef { groupId: string; photoId: string }

/** Covers the initials or the rings behind it. While it loads, and when the photo no longer exists, those stay in view. */
export function GroupPicture({ picture }: { picture?: PictureRef }) {
  return picture ? <Picture key={picture.photoId} {...picture} /> : null;
}

function Picture({ groupId, photoId }: PictureRef) {
  const { url, onError } = useSignedImage({ groupId, photoId, variant: "PHOTO_VARIANT_THUMBNAIL" });
  if (!url) return null;
  // Not next/image: its optimizer would fetch and cache a private photo on the server.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" referrerPolicy="no-referrer" onError={onError} className="group-picture" />;
}
