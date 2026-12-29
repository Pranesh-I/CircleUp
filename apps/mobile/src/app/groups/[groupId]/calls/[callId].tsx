import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/auth";
import { CallConnection, type CallView, type Device, type Ending } from "@/calls/connection";
import { canEnd, endCall } from "@/calls/end";
import { DeviceButton, LeaveButton, Tiles } from "@/calls/tiles";
import { config } from "@/config";
import { ConfirmAction } from "@/expenses/parts";
import { useGroupFrame } from "@/groups/frame";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CLOSED, isOver, isVideo, kindOf, listNames, withStatus } from "@/lib/calls";
import { loadNames, UNKNOWN } from "@/lib/people";
import { colourOf, groupColours, neutral } from "@/ui/colours";
import { Button, Card, ErrorNote, Loading, Note, Page, Switch, Text } from "@/ui/parts";
import { EDGE } from "@/ui/theme";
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
  const insets = useSafeAreaInsets();
  const { group, me } = useGroupFrame() ?? {};
  const { deep } = groupColours[colourOf(group ?? { groupId })];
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
    back();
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
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: "/groups/[groupId]/calls", params: { groupId } }));
  if (!call) return <Before onBack={back}><ErrorNote error={error} messages={CLOSED} />{!error && <Loading />}</Before>;

  const endForAll = canEnd(call, me, group?.ownerAccountId) && (
    <ConfirmAction
      label="End call for everybody" title="End the call for everybody?" confirm="End call" confirming="Ending" dismiss="Keep call"
      messages={{ ...CLOSED, PERMISSION_DENIED: "Only the person who started this call or the group’s owner can end it." }}
      perform={(key) => endCall(api, path, key)} onRefused={() => void reload()}
      onDone={() => {
        connection.current?.close();
        setView(undefined);
        back();
      }}
    >
      Everybody who is in it leaves at once, and it stops ringing. To go on without you, choose “Leave call” instead.
    </ConfirmAction>
  );

  if (view) {
    const missing = withStatus(call, "RINGING").filter((id) => !view.people.some((one) => one.accountId === id));
    return (
      <View style={{ flex: 1, backgroundColor: deep, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={{ padding: EDGE, gap: 14 }}>
          <View style={{ alignItems: "center" }}>
            <Text kind="heading" style={{ color: neutral.surface }}>{group?.name ?? kindOf(call)}</Text>
            <Text style={{ color: neutral.surface, textAlign: "center" }}>{missing.length > 0 ? `It rings for ${listNames(missing.map(nameOf))}.` : "You are in the call"}</Text>
          </View>
          {view.isReconnecting && <Note tone="warn">The connection is interrupted. We are trying to bring you back.</Note>}
          {(["microphone", "camera"] as const).map((device) => problems[device] && <Note key={device} tone="danger">{PROBLEMS[device]}</Note>)}
          <Tiles people={view.people} nameOf={nameOf} />
        </ScrollView>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, padding: EDGE }}>
          <DeviceButton icon="microphone" label="Microphone" isOn={turning.microphone ?? view.microphone} onChange={(isOn) => void turn("microphone", isOn)} />
          {hasCamera && <DeviceButton icon="camera" label="Camera" isOn={turning.camera ?? view.camera} onChange={(isOn) => void turn("camera", isOn)} />}
          <LeaveButton onPress={goAway} />
          {endForAll && <View style={{ flexBasis: "100%" }}>{endForAll}</View>}
        </View>
      </View>
    );
  }

  const inside = withStatus(call, "JOINED");
  if (isOver(call)) return <Before onBack={back}><Note>{ENDINGS.over}</Note></Before>;
  return (
    <Before onBack={back}>
      <Card>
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
      <Button kind="danger" label="Decline" busyLabel="Declining" isBusy={decline.isPending} isDisabled={join.isPending} onPress={() => void decline.run(null, back)} />
      {endForAll}
      </Card>
    </Before>
  );
}

/** The page has no title bar, because a call has the whole screen. */
function Before({ onBack, children }: { onBack: () => void; children: React.ReactNode }) {
  return <SafeAreaView style={{ flex: 1 }}><Page>{children}<Button kind="ordinary" label="Back to the calls" icon="previous" onPress={onBack} /></Page></SafeAreaView>;
}
