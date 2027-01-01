import { useState } from "react";
import { api } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import { Card, ErrorNote, Switch, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

/** Counts at once, for this account on every phone. Other groups stay as they are. */
export function MuteGroup({ groupId, isMuted: loaded }: { groupId: string; isMuted: boolean }) {
  /** What was saved last, until the page is read again with something else. */
  const [last, setLast] = useState<{ after: boolean; isMuted: boolean }>();
  const isMuted = last?.after === loaded ? last.isMuted : loaded;
  const save = useAction((muted: boolean, key) => unwrap(api.PUT("/v1/me/muted-groups/{groupId}", { params: { path: { groupId }, header: withKey(key) }, body: { muted } })));
  return (
    <Card>
      <Text kind="heading">Notifications</Text>
      <ErrorNote error={save.error} />
      <Switch label="Mute this group" isOn={isMuted} isDisabled={save.isPending} onChange={(muted) => void save.run(muted, () => setLast({ after: loaded, isMuted: muted }))} />
      <Text kind="extra">Your phones then stay silent for this group, and its calls do not ring. Messages and events still appear in CircleUp. Nobody else sees this.</Text>
    </Card>
  );
}
