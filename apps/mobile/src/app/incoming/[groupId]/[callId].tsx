import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { Vibration } from "react-native";
import { api } from "@/auth";
import { RingingCard } from "@/calls/ringing-card";
import { unwrap, withKey } from "@/lib/api/client";
import { CLOSED, kindOf, withStatus } from "@/lib/calls";
import { loadNames, UNKNOWN } from "@/lib/people";
import { useSettings } from "@/settings";
import { colourOf } from "@/ui/colours";
import { ErrorNote } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Somebody calls (M19). It closes by itself when the call no longer rings for this person. */
export default function IncomingCall() {
  const path = useLocalSearchParams<{ groupId: string; callId: string }>();
  const router = useRouter();
  const { callPosition } = useSettings();
  const { data, error } = useData(path.callId, async () => {
    const [{ call }, { account }, { group }] = await Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}/calls/{callId}", { params: { path } })),
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId: path.groupId } } })),
    ]);
    if (!call) return undefined;
    return { call, group, names: await loadNames(api, [call.initiatorAccountId]), isForMe: withStatus(call, "RINGING").includes(account?.accountId ?? "") };
  }, 2_000);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const stop = useEffectEvent(close);
  const isOver = data?.isForMe === false;
  useEffect(() => { if (isOver) stop(); }, [isOver]);
  useEffect(() => {
    Vibration.vibrate([0, 900, 1_100], true);
    return () => Vibration.cancel();
  }, []);

  const decline = useAction((_: null, key) => unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/decline", { params: { path, header: withKey(key) } })));
  // As with Accept in the notification: the camera is only turned on in the call.
  const accept = () => router.replace({ pathname: "/groups/[groupId]/calls/[callId]", params: { ...path, join: "now", microphone: "on", camera: "off" } });

  const call = data?.call;
  const problem = decline.error ?? error;
  return (
    <RingingCard
      title={data?.group?.name ?? "Incoming call"} colour={colourOf(data?.group ?? { groupId: path.groupId })} position={callPosition} isBusy={decline.isPending}
      text={call ? `${data.names[call.initiatorAccountId] ?? UNKNOWN} is calling\n${kindOf(call)}` : "Loading"}
      onDecline={() => void decline.run(null, close)} onAccept={call && accept}
    >
      {problem !== undefined && <ErrorNote error={problem} messages={CLOSED} />}
    </RingingCard>
  );
}
