import { useEffect, useState } from "react";
import { api } from "@/auth";
import { useAction } from "@/ui/use-action";
import { storageOrigin } from "./config";
import { photoLink, type Variant } from "./load";

/** The source for an <Image>, in memory only. A link that no longer works is replaced once, then the person decides. */
export function useSignedImage(groupId: string, photoId: string, variant: Variant) {
  const [url, setUrl] = useState<string>();
  const [failures, setFailures] = useState(0);
  const { run, isPending, error } = useAction((_: null, key) => photoLink(api, storageOrigin, { groupId, photoId, variant }, key));
  // Only once: every link after the first follows a failure.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void run(null, setUrl); }, []);
  return {
    // The key names the picture and not the link, so a new link does not load it again.
    source: url ? { uri: url, cacheKey: `${photoId} ${variant}` } : undefined,
    error,
    hasFailed: !isPending && (error !== undefined || failures > 1),
    onLoad: () => setFailures(0),
    /** Its text could contain the link, so nobody gets it. */
    onError: () => {
      setUrl(undefined);
      setFailures(failures + 1);
      if (failures === 0) void run(null, setUrl);
    },
    retry: () => {
      setFailures(0);
      void run(null, setUrl);
    },
  };
}
