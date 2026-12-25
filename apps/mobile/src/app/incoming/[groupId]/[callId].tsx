import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import { Vibration, View } from "react-native";
import { api } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import { CLOSED, isVideo, kindOf, withStatus } from "@/lib/calls";
import { loadNames, UNKNOWN } from "@/lib/people";
import { Button, ErrorNote, Face, Loading, Page, Switch, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Somebody calls (M19). It closes by itself when the call no longer rings for this person. */
export default function IncomingCall() {
  const path = useLocalSearchParams<{ groupId: string; callId: string }>();
  const router = useRouter();
  const [wanted, setWanted] = useState({ microphone: true, camera: false });
  const { data, error } = useData(path.callId, async () => {
    const [{ call }, { account }, { group }] = await Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}/calls/{callId}", { params: { path } })),
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId: path.groupId } } })),
    ]);
    if (!call) return undefined;
    return { call, group: group?.name, names: await loadNames(api, [call.initiatorAccountId]), isForMe: withStatus(call, "RINGING").includes(account?.accountId ?? "") };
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
  const join = () => router.replace({
    pathname: "/groups/[groupId]/calls/[callId]",
    params: { ...path, join: "now", microphone: wanted.microphone ? "on" : "off", camera: wanted.camera ? "on" : "off" },
  });

  const call = data?.call;
  const caller = call && (data.names[call.initiatorAccountId] ?? UNKNOWN);
  return (
    <Page footer={(
      <>
        <Button label="Join" isDisabled={!call || decline.isPending} onPress={join} />
        <Button kind="danger" label="Decline" busyLabel="Declining" isBusy={decline.isPending} onPress={() => void decline.run(null, close)} />
      </>
    )}>
      <View accessibilityLiveRegion="assertive" style={{ paddingTop: 56, alignItems: "center", gap: 12 }}>
        {call && caller && <Face accountId={call.initiatorAccountId} name={caller} size={210} />}
        <Text kind="title" style={{ textAlign: "center" }}>{caller ? `${caller} is calling` : "Incoming call"}</Text>
        {call && <Text style={{ textAlign: "center" }}>{[kindOf(call), data.group].filter(Boolean).join(", ")}</Text>}
      </View>
      {!data && !error && <Loading />}
      <ErrorNote error={decline.error ?? error} messages={CLOSED} />
      {call && !call.eventId && (
        <View>
          <Switch label="Microphone" isOn={wanted.microphone} onChange={(microphone) => setWanted((now) => ({ ...now, microphone }))} />
          {isVideo(call) && <Switch label="Camera" isOn={wanted.camera} onChange={(camera) => setWanted((now) => ({ ...now, camera }))} />}
        </View>
      )}
    </Page>
  );
}
