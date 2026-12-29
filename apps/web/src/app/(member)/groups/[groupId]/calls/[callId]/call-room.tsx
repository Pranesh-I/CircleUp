"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { DeclineCall } from "@/components/decline-call";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import { Switch } from "@/components/switch";
import { Button, Card, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { CallConnection, type CallView, type Device, type DeviceProblem, type Ending } from "@/lib/call-connection";
import { CLOSED, isOver, isVideo, listNames, withStatus } from "@/lib/calls";
import { loadPage } from "@/lib/load-page";
import { setInCall, takeAccepted } from "@/lib/ringing";
import { useOwnDocument } from "./own-document";
import { PeopleInCall } from "./people";

const ENDINGS: Record<Ending, string> = {
  over: "The call has ended.",
  removed: "You are no longer in this call.",
  elsewhere: "You joined this call in another window or on another device. It goes on there.",
  lost: "The connection to the call was lost. You can join again.",
};
const PROBLEMS: Record<DeviceProblem, (device: Device) => string> = {
  blocked: (device) => `Your browser does not let CircleUp use the ${device}. Allow it in the browser's settings for this page, then turn it on here.`,
  missing: (device) => `No ${device} was found on this device.`,
  failed: (device) => `The ${device} could not be turned on. Another app may be using it.`,
};
const WARN_MS = 5 * 60_000;

/** Before, during and after one's own stay in a call. */
export function CallRoom({ call, me, canEnd, names, livekitOrigin }: {
  call: Schemas["Call"];
  me: string;
  /** The person who started it, and the group's owner. */
  canEnd: boolean;
  names: Record<string, string>; livekitOrigin: string;
}) {
  useOwnDocument();
  const router = useRouter();
  const { groupId, callId } = call;
  const path = { groupId, callId };
  const hasCamera = isVideo(call);
  const [wanted, setWanted] = useState({ microphone: true, camera: false });
  const [view, setView] = useState<CallView>();
  const [ending, setEnding] = useState<Ending>();
  const [problems, setProblems] = useState<Partial<Record<Device, DeviceProblem>>>({});
  /** What was asked for and is not done yet. */
  const [turning, setTurning] = useState<Partial<Record<Device, boolean>>>({});
  const asked = useRef<Partial<Record<Device, boolean>>>({});
  const [isLeaving, setLeaving] = useState(false);
  const connection = useRef<CallConnection>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => connection.current?.close(), []);

  /** The switch can be pressed again while the device is still busy. The last press counts. */
  async function turn(device: Device, isOn: boolean) {
    const isBusy = asked.current[device] !== undefined;
    asked.current[device] = isOn;
    setTurning((current) => ({ ...current, [device]: isOn }));
    if (isBusy) return;
    let next = isOn;
    let problem: DeviceProblem | undefined;
    for (;;) {
      problem = await connection.current?.turn(device, next);
      const last = asked.current[device];
      if (last === undefined || last === next) break;
      next = last;
    }
    asked.current[device] = undefined;
    setProblems((current) => ({ ...current, [device]: problem }));
    setTurning((current) => ({ ...current, [device]: undefined }));
  }

  const join = useAction(async (api, _: null, key) => {
    const { serverUrl, accessToken, joinWithMediaOff } = await unwrap(
      api.POST("/v1/groups/{groupId}/calls/{callId}/join", { params: { path, header: withKey(key) } }),
    );
    const opened = new CallConnection(livekitOrigin, setView, (why) => {
      setView(undefined);
      setEnding(why);
      router.refresh(); // The server knows whether the call goes on, and for whom.
    });
    connection.current?.close();
    connection.current = opened;
    await opened.open(serverUrl, accessToken);
    return joinWithMediaOff;
  });
  function enter() {
    setEnding(undefined);
    setProblems({});
    void join.run(null, async (joinWithMediaOff) => {
      if (joinWithMediaOff) return;
      // Both at once, so that neither starts later against a press made in the meantime.
      await Promise.all([wanted.microphone && turn("microphone", true), hasCamera && wanted.camera && turn("camera", true)]);
    }, (error) => { if (error instanceof ApiError && !error.isAmbiguous && error.status !== 401) router.refresh(); });
  }

  // Accepted while it rang on another page.
  const enterAccepted = useEffectEvent(() => { if (takeAccepted(callId) && !isOver(call)) enter(); });
  useEffect(() => {
    const timer = setTimeout(enterAccepted);
    return () => clearTimeout(timer);
  }, []);
  const isBusy = view !== undefined || join.pending;
  useEffect(() => {
    setInCall(isBusy);
    return () => setInCall(false);
  }, [isBusy]);

  const leave = useAction((api, _: null, key) => unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/leave", { params: { path, header: withKey(key) } })));
  async function goAway() {
    setLeaving(true);
    connection.current?.close(); // First, so that nobody is heard while the request is under way.
    await leave.run(null); // If it fails, the server notices the absence after some seconds.
    loadPage(`/groups/${groupId}/calls`);
  }

  const endForAll = canEnd && (
    <ConfirmAction
      label="End call for everybody" title="End the call for everybody?" confirm="End call" confirming="Ending…" dismiss="Keep call"
      perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/end", { params: { path, header: withKey(key) } }))}
      onDone={() => {
        connection.current?.close();
        loadPage(`/groups/${groupId}/calls`);
      }}
    >
      Everybody who is in it leaves at once, and it stops ringing. To go on without you, choose “Leave call” instead.
    </ConfirmAction>
  );

  // The API tells the others who are not in the call yet. What counts inside the call comes from LiveKit.
  const report = useAction((api, body: Schemas["SetMediaStateBody"], key) => unwrap(
    api.PUT("/v1/groups/{groupId}/calls/{callId}/media-state", { params: { path, header: withKey(key) }, body }),
  ));
  const isIn = view !== undefined;
  const { microphone = false, camera = false } = view ?? {};
  const isTurning = turning.microphone !== undefined || turning.camera !== undefined;
  const reported = useRef("");
  const tellState = useEffectEvent(() => {
    const state = JSON.stringify([microphone, camera]);
    if (report.pending || reported.current === state) return;
    reported.current = state;
    void report.run({ audioMuted: !microphone, videoMuted: !camera });
  });
  useEffect(() => {
    if (isIn && !isTurning) tellState();
    if (!isIn) reported.current = "";
  }, [isIn, isTurning, microphone, camera, report.pending]);

  useEffect(() => { if (isIn) heading.current?.focus(); }, [isIn]);
  // Who still rings, and the names of new members.
  const present = view?.people.map((one) => one.accountId).sort().join() ?? "";
  useEffect(() => { if (present) router.refresh(); }, [present, router]);
  const isSoonOver = useSoonOver(call.endDeadline);

  if (!view) {
    if (isOver(call)) return <Notice>{ENDINGS.over}</Notice>;
    const inside = withStatus(call, "JOINED").filter((id) => id !== me);
    return (
      <>
        {ending && <Notice tone={ending === "lost" ? "danger" : "info"}>{ENDINGS[ending]}</Notice>}
        <ErrorNotice error={join.error} messages={CLOSED} />
        <div className="max-w-[35rem]">
          <p className="mb-4 break-words">{inside.length ? `In the call: ${listNames(inside.map((id) => names[id] || "an unknown member"))}` : "Nobody is in the call yet."}</p>
          {call.eventId ? <p className="mb-4 text-muted">An event started this call. You join with {hasCamera ? "microphone and camera" : "the microphone"} off, and can turn {hasCamera ? "them" : "it"} on in the call.</p> : (
            <div className="mb-5 border-b border-line">
              <Switch icon="mic" label="Microphone" checked={wanted.microphone} disabled={join.pending} onChange={(on) => setWanted((now) => ({ ...now, microphone: on }))} />
              {hasCamera && <Switch icon="video" label="Camera" checked={wanted.camera} disabled={join.pending} onChange={(on) => setWanted((now) => ({ ...now, camera: on }))} />}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button disabled={join.pending} onClick={enter}><Icon name="call" />{join.pending ? "Connecting…" : ending ? "Join again" : "Join call"}</Button>
            {withStatus(call, "RINGING").includes(me) && <DeclineCall call={call} onDone={() => loadPage(`/groups/${groupId}/calls`)} />}
            {endForAll}
          </div>
        </div>
      </>
    );
  }

  const invited = (status: string) => withStatus(call, status).filter((id) => !view.people.some((one) => one.accountId === id)).map((id) => names[id] || "an unknown member");
  const [ringing, declined] = [invited("RINGING"), invited("DECLINED")];
  return (
    <div className="in-call">
      <h2 ref={heading} tabIndex={-1} className="mb-4 text-center text-lg font-bold">You are in the call</h2>
      <div role="status">
        {view.isReconnecting && <p className="mb-4 rounded-md bg-warn-tint px-4 py-3 text-warn">The connection is interrupted. We are trying to bring you back…</p>}
        {isSoonOver && <p className="mb-4 rounded-md bg-warn-tint px-4 py-3 text-warn">This call ends at {formatClock(call.endDeadline)}, because a call has a time limit.</p>}
      </div>
      {(["microphone", "camera"] as const).map((device) => problems[device] && <Notice key={device} tone="danger">{PROBLEMS[problems[device]](device)}</Notice>)}
      {!view.canHear && <div className="mb-4"><Button onClick={() => connection.current?.startSound()}>Turn on sound</Button></div>}
      <PeopleInCall people={view.people} names={names} />
      {(ringing.length > 0 || declined.length > 0) && (
        <Card title="Not in the call">
          {ringing.length > 0 && <p className="break-words">It rings for {listNames(ringing)}.</p>}
          {declined.length > 0 && <p className="break-words">Declined: {listNames(declined)}</p>}
        </Card>
      )}
      <section aria-label="Your microphone and camera" className="call-controls">
        <div className="call-switches">
          <Switch icon="mic" label="Microphone" checked={turning.microphone ?? view.microphone} disabled={isLeaving} onChange={(on) => void turn("microphone", on)} />
          {hasCamera && <Switch icon="video" label="Camera" checked={turning.camera ?? view.camera} disabled={isLeaving} onChange={(on) => void turn("camera", on)} />}
        </div>
        <div className="call-ends">
          {endForAll}
          <div className="grid lg:min-w-40"><Button className="leave-call" disabled={isLeaving} onClick={() => void goAway()}>{isLeaving ? "Leaving…" : "Leave call"}</Button></div>
        </div>
      </section>
    </div>
  );
}

function formatClock(time: string | undefined): string {
  return time ? new Intl.DateTimeFormat("en-GB", { timeStyle: "short" }).format(new Date(time)) : "its limit";
}

/** True in the last minutes before the time limit. */
function useSoonOver(deadline: string | undefined): boolean {
  const [warned, setWarned] = useState<string>();
  useEffect(() => {
    const wait = Date.parse(deadline ?? "") - WARN_MS - Date.now();
    if (Number.isNaN(wait)) return;
    const timer = setTimeout(() => setWarned(deadline), Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [deadline]);
  return deadline !== undefined && warned === deadline;
}
