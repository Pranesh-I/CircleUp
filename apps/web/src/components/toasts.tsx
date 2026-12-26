"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CheckMark } from "./check-mark";
import { Icon } from "./icon";

interface Toast { id: number; text: string }

const SHOWN_MS = 6_000;
/** More than these would hide the page. */
const MOST = 4;
const NONE: Toast[] = [];
let toasts = NONE;
let last = 0;
const listeners = new Set<() => void>();

function change(next: Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}
const remove = (id: number) => change(toasts.filter((one) => one.id !== id));

/** Says shortly that something worked. Never the only place for a failure, or for something that has to be done next. */
export function toast(text: string): void {
  last += 1;
  // The same words twice would say nothing more.
  change([...toasts.filter((one) => one.text !== text), { id: last, text }].slice(-MOST));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** The newest one lies on top. With the mouse or the keyboard on them they spread out, and wait. */
export function Toasts() {
  const shown = useSyncExternalStore(subscribe, () => toasts, () => NONE);
  const [isHeld, setHeld] = useState(false);
  return (
    <ol
      aria-live="polite" aria-relevant="additions" aria-label="What worked" className="toasts"
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
    >
      {shown.map((one) => <ToastItem key={one.id} toast={one} isHeld={isHeld && shown.length > 0} />)}
    </ol>
  );
}

function ToastItem({ toast: { id, text }, isHeld }: { toast: Toast; isHeld: boolean }) {
  useEffect(() => {
    if (isHeld) return;
    const timer = setTimeout(() => remove(id), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [id, isHeld]);
  return (
    <li className="toast">
      <CheckMark />
      <p>{text}</p>
      <button type="button" aria-label="Close" onClick={() => remove(id)}><Icon name="close" /></button>
    </li>
  );
}
