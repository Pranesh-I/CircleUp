"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { CSRF_HEADER } from "@/lib/api/csrf";
import type { IncomingCall as Call } from "@/lib/calls";
import { loadPage } from "@/lib/load-page";
import { isInCall, rememberAccepted, startSound } from "@/lib/ringing";
import { DeclineCall } from "./decline-call";
import { Face } from "./face";
import { Icon } from "./icon";
import { useCsrfToken } from "./session";
import { Button } from "./ui";

/** After this many looks without an answer, nobody knows whether it still rings. */
const MOST_FAILURES = 4;

/** Rings on every page, for as long as the call rings for this person. */
export function IncomingCall() {
  const csrfToken = useCsrfToken();
  const pathname = usePathname();
  const router = useRouter();
  const [call, setCall] = useState<Call>();
  const isLooking = useRef(false);
  const failures = useRef(0);
  /** Declined or accepted here. An answer that was on its way must not bring it back. */
  const answered = useRef("");

  const look = useEffectEvent(async (): Promise<boolean> => {
    if (isLooking.current) return true;
    if (isInCall()) {
      setCall(undefined);
      return true;
    }
    isLooking.current = true;
    try {
      const response = await fetch("/api/incoming-call", { headers: { [CSRF_HEADER]: csrfToken }, cache: "no-store" });
      if (response.status === 401) {
        setCall(undefined);
        return false; // Signed out. The next page load starts again.
      }
      if (!response.ok) throw new Error("no answer");
      const { call: next } = (await response.json()) as { call?: Call };
      failures.current = 0;
      setCall((before) => (!next || next.callId === answered.current || isInCall() ? undefined : before?.callId === next.callId ? before : next));
    } catch {
      failures.current += 1;
      if (failures.current >= MOST_FAILURES) setCall(undefined);
    } finally {
      isLooking.current = false;
    }
    return true;
  });
  useEffect(() => {
    const ticker = new Worker(new URL("./ticker.ts", import.meta.url), { type: "module" });
    const now = () => void look().then((goesOn) => { if (!goesOn) ticker.terminate(); });
    ticker.onmessage = now;
    now();
    return () => ticker.terminate();
  }, []);

  // The page of this call has the same buttons.
  if (!call || pathname === `/groups/${call.groupId}/calls/${call.callId}`) return null;
  return (
    <Ringing
      key={call.callId} call={call}
      onAnswered={() => { answered.current = call.callId; }}
      onDeclined={() => {
        setCall(undefined);
        router.refresh();
      }}
    />
  );
}

/** The browser would choose the first button, and somebody who is typing would answer by accident. */
function open(dialog: HTMLDialogElement): void {
  dialog.showModal();
  dialog.focus();
}

/** A dialog, so that it is above every other one. */
function Ringing({ call, onAnswered, onDeclined }: { call: Call; onAnswered: () => void; onDeclined: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [isAccepted, setAccepted] = useState(false);
  const isVideo = call.kind === "CALL_KIND_VIDEO";
  const caller = call.caller || "An unknown member";
  const title = call.isFromEvent ? "A call has started" : `${caller} is calling`;

  // Before the dialog leaves the page, so that the focus goes back to where it was.
  useLayoutEffect(() => {
    const shown = dialog.current!;
    open(shown);
    return () => shown.close();
  }, []);
  useEffect(() => (isAccepted ? undefined : startSound()), [isAccepted]);
  // For somebody who looks at another tab.
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => { if (document.title === title) document.title = before; };
  }, [title]);

  return (
    <dialog
      ref={dialog} role="alertdialog" aria-labelledby="incoming-title" aria-describedby="incoming-text" tabIndex={-1} className="incoming"
      // Escape would close it, and pressed again also the dialog below, with what was typed there.
      onKeyDown={(event) => { if (event.key === "Escape") event.preventDefault(); }}
      onCancel={(event) => event.preventDefault()}
      // A browser may close it all the same. It goes on ringing until there is an answer.
      onClose={(event) => { if (event.currentTarget.isConnected) open(event.currentTarget); }}
    >
      <Face name={call.isFromEvent ? call.group : call.caller} />
      <h2 id="incoming-title" className="mt-4 text-2xl font-extrabold break-words">{title}</h2>
      <div id="incoming-text">
        <p className="mt-1 break-words">{[isVideo ? "Video call" : "Audio call", call.group].filter(Boolean).join(", ")}</p>
        <p className="mt-1 mb-5 text-sm text-muted">{call.isFromEvent ? `You join with ${isVideo ? "microphone and camera" : "the microphone"} off.` : `You join with the microphone on${isVideo ? " and the camera off" : ""}.`}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Button
          disabled={isAccepted}
          onClick={() => {
            onAnswered();
            setAccepted(true);
            rememberAccepted(call.callId);
            loadPage(`/groups/${call.groupId}/calls/${call.callId}`);
          }}
        >
          <Icon name={isVideo ? "video" : "call"} />{isAccepted ? "Opening…" : "Accept"}
        </Button>
        {!isAccepted && <DeclineCall call={call} onDone={() => { onAnswered(); onDeclined(); }} />}
      </div>
    </dialog>
  );
}
