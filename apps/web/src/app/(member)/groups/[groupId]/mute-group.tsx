"use client";

import { useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Switch } from "@/components/switch";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";

/** Counts at once, for this account on every phone. Other groups stay as they are. */
export function MuteGroup({ groupId, isMuted: loaded }: { groupId: string; isMuted: boolean }) {
  /** What was saved last, until the page is read again with something else. */
  const [last, setLast] = useState<{ after: boolean; isMuted: boolean }>();
  const isMuted = last?.after === loaded ? last.isMuted : loaded;
  const { run, pending, error } = useAction((api, muted: boolean, key) => unwrap(
    api.PUT("/v1/me/muted-groups/{groupId}", { params: { path: { groupId }, header: withKey(key) }, body: { muted } }),
  ));
  return (
    <>
      <ErrorNotice error={error} />
      <Switch icon="bell" label="Mute this group" checked={isMuted} disabled={pending} onChange={(muted) => void run(muted, () => setLast({ after: loaded, isMuted: muted }))} />
      <p className="mt-3 text-sm text-muted">Your phones then stay silent for this group, and its calls do not ring. Messages and events still appear in CircleUp. Nobody else sees this.</p>
    </>
  );
}
