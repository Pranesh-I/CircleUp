"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { useAction } from "./use-action";

export interface PhotoRef { groupId: string; photoId: string; variant: Schemas["PhotoVariant"] }

/** Asks for a link to one photo. Links work for 60 seconds, so ask right before using one, and never store it. */
export function useDownloadLink() {
  return useAction((api, { groupId, photoId, variant }: PhotoRef, key) => unwrap(
    api.POST("/v1/groups/{groupId}/photos/{photoId}/download-url", { params: { path: { groupId, photoId }, header: withKey(key) }, body: { variant } }),
  ).then(({ download }) => {
    if (!download) throw new Error("the API returned no link");
    return download.url;
  }));
}

/** The address for an <img>. A link that no longer works is replaced once, then the person decides. */
export function useSignedImage(photo: PhotoRef) {
  const { run, error, pending } = useDownloadLink();
  const [url, setUrl] = useState<string>();
  const [failures, setFailures] = useState(0);
  const load = useEffectEvent(() => run(photo, setUrl));
  useEffect(() => { void load(); }, []);

  return {
    url,
    pending,
    error,
    failed: !pending && (Boolean(error) || failures > 1),
    onError() {
      setUrl(undefined);
      setFailures(failures + 1);
      if (failures === 0) void run(photo, setUrl);
    },
    retry() {
      setFailures(0);
      void run(photo, setUrl);
    },
  };
}
