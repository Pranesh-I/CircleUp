import { VideoTrack } from "@livekit/react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { CallConnection, type CallView, type Device, type Ending } from "@/calls/connection";
import { config } from "@/config";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CLOSED, isOver, isVideo, kindOf, listNames, withStatus } from "@/lib/calls";
import { loadNames, UNKNOWN } from "@/lib/people";
import { Button, ErrorNote, Face, Loading, Note, Page, Row, Switch, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

const ENDINGS: Record<Ending, string> = {
  over: "The call has ended.",
  removed: "You are no longer in this call.",
  elsewhere: "You joined this call on another device. It goes on there.",
  lost: "The connection to the call was lost. You can join again.",
};
const PROBLEMS: Record<Device, string> = {
  microphone: "The microphone could not be turned on. Allow it for CircleUp in the phone's settings, or close another app that uses it.",
  camera: "The camera could not be turned on. Allow it for CircleUp in the phone's settings, or close another app that uses it.",
};

/** Before, during and after one's own stay in a call. */
export default function CallScreen() {
  const { groupId, callId, ...arrived } = useLocalSearchParams<{ groupId: string; callId: string; join?: string; microphone?: string; camera?: string }>();
  const path = { groupId, callId };
  const router = useRouter();
  const { data, error, reload } = useData(path.callId, async () => {
    const { call } = await unwrap(api.GET("/v1/groups/{groupId}/calls/{callId}", { params: { path } }));
    return call && { call, names: await loadNames(api, call.participants.map((one) => one.accountId)) };
  }, 5_000);
  const [wanted, setWanted] = useState({ microphone: arrived.microphone !== "off", camera: arrived.camera === "on" });
  const [view, setView] = useState<CallView>();
  const [ending, setEnding] = useState<Ending>();
  const [problems, setProblems] = useState<Partial<Record<Device, boolean>>>({});
  const [turning, setTurning] = useState<Partial<Record<Device, boolean>>>({});
  const asked = useRef<Partial<Record<Device, boolean>>>({});
  const connection = useRef<CallConnection>(undefined);
  useEffect(() => () => connection.current?.close(), []);

  /** The switch can be pressed again while the device is still busy. The last press counts. */
  async function turn(device: Device, isOn: boolean) {
    const isBusy = asked.current[device] !== undefined;
    asked.current[device] = isOn;
    setTurning((now) => ({ ...now, [device]: isOn }));
    if (isBusy) return;
    let [next, worked] = [isOn, true];
    for (;;) {
      worked = await connection.current?.turn(device, next) ?? true;
      const last = asked.current[device];
      if (last === undefined || last === next) break;
      next = last;
    }
    asked.current[device] = undefined;
    setProblems((now) => ({ ...now, [device]: !worked }));
    setTurning((now) => ({ ...now, [device]: undefined }));
  }

  const join = useAction(async (_: null, key) => {
    const { serverUrl, accessToken, joinWithMediaOff } = await unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/join", { params: { path, header: withKey(key) } }));
    connection.current?.close();
    const opened = new CallConnection(config.livekitOrigin, setView, (why) => {
      setView(undefined);
      setEnding(why);
      void reload(); // The server knows whether the call goes on, and for whom.
    });
    connection.current = opened;
    await opened.open(serverUrl, accessToken);
    return joinWithMediaOff;
  });
  const enter = () => {
    setEnding(undefined);
    setProblems({});
    void join.run(null, (joinWithMediaOff) => {
      if (joinWithMediaOff) return;
      if (wanted.microphone) void turn("microphone", true);
      if (hasCamera && wanted.camera) void turn("camera", true);
    });
  };
  const leave = useAction((_: null, key) => unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/leave", { params: { path, header: withKey(key) } })));
  const goAway = () => {
    connection.current?.close(); // First, so that nobody is heard while the request is under way.
    setView(undefined);
    void leave.run(null); // If it fails, the server notices the absence after some seconds.
    router.back();
  };
  const decline = useAction((_: null, key) => unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/decline", { params: { path, header: withKey(key) } })));

  // The API tells the others who are not in the call yet. What counts inside the call comes from LiveKit.
  const { microphone, camera } = view ?? {};
  const report = useAction((body: Schemas["SetMediaStateBody"], key) => unwrap(api.PUT("/v1/groups/{groupId}/calls/{callId}/media-state", { params: { path, header: withKey(key) }, body })));
  const reported = useRef("");
  useEffect(() => {
    const state = microphone === undefined ? "" : `${microphone} ${camera}`;
    if (report.isPending || reported.current === state) return;
    reported.current = state;
    if (state) void report.run({ audioMuted: !microphone, videoMuted: !camera });
  }, [microphone, camera, report]);

  const call = data?.call;
  const nameOf = (id: string) => data?.names[id] ?? UNKNOWN;
  const hasCamera = call !== undefined && isVideo(call);

  // Whoever pressed Join on the ringing screen is not asked again.
  const isExpected = useRef(arrived.join === "now");
  const arrive = useEffectEvent(enter);
  const canEnter = call !== undefined && !isOver(call);
  useEffect(() => {
    if (!canEnter || !isExpected.current) return;
    isExpected.current = false;
    arrive();
  }, [canEnter]);
  if (!call) return <Page><ErrorNote error={error} messages={CLOSED} />{!error && <Loading />}</Page>;

  if (view) {
    const missing = withStatus(call, "RINGING").filter((id) => !view.people.some((one) => one.accountId === id));
    return (
      <Page footer={(
        <>
          <Switch label="Microphone" isOn={turning.microphone ?? view.microphone} onChange={(isOn) => void turn("microphone", isOn)} />
          {hasCamera && <Switch label="Camera" isOn={turning.camera ?? view.camera} onChange={(isOn) => void turn("camera", isOn)} />}
          <Button kind="danger" label="Leave call" onPress={goAway} />
        </>
      )}>
        <Text kind="heading">You are in the call</Text>
        {view.isReconnecting && <Note tone="warn">The connection is interrupted. We are trying to bring you back.</Note>}
        {(["microphone", "camera"] as const).map((device) => problems[device] && <Note key={device} tone="danger">{PROBLEMS[device]}</Note>)}
        {view.people.map((one) => (
          <View key={one.accountId} style={{ gap: 8 }}>
            {one.picture && <VideoTrack trackRef={one.picture} mirror={one.isMe} objectFit="cover" style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 6, overflow: "hidden" }} />}
            <Row
              face={<Face accountId={one.accountId} name={nameOf(one.accountId)} size={72} />} title={nameOf(one.accountId) + (one.isMe ? " (you)" : "")}
              extra={one.isSpeaking ? "Speaking" : one.hasMicrophone ? "Microphone on" : "Microphone off"}
            />
          </View>
        ))}
        {missing.length > 0 && <Text kind="extra">It rings for {listNames(missing.map(nameOf))}.</Text>}
      </Page>
    );
  }

  const inside = withStatus(call, "JOINED");
  if (isOver(call)) return <Page><Note>{ENDINGS.over}</Note></Page>;
  return (
    <Page>
      <Text kind="title">{kindOf(call)}</Text>
      {ending && <Note tone={ending === "lost" ? "danger" : "info"}>{ENDINGS[ending]}</Note>}
      <ErrorNote error={join.error ?? decline.error} messages={CLOSED} />
      <Text>{inside.length ? `In the call: ${listNames(inside.map(nameOf))}` : "Nobody is in the call yet."}</Text>
      {call.eventId ? <Text kind="extra">An event started this call. You join with everything off, and can turn it on in the call.</Text> : (
        <View>
          <Switch label="Microphone" isOn={wanted.microphone} isDisabled={join.isPending} onChange={(isOn) => setWanted((now) => ({ ...now, microphone: isOn }))} />
          {hasCamera && <Switch label="Camera" isOn={wanted.camera} isDisabled={join.isPending} onChange={(isOn) => setWanted((now) => ({ ...now, camera: isOn }))} />}
        </View>
      )}
      <Button label={ending ? "Join again" : "Join call"} busyLabel="Connecting" isBusy={join.isPending} onPress={enter} />
      <Button kind="danger" label="Decline" busyLabel="Declining" isBusy={decline.isPending} isDisabled={join.isPending} onPress={() => void decline.run(null, () => router.back())} />
    </Page>
  );
}
