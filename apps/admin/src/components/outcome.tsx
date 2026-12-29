"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { CheckMark } from "./check-mark";
import { Icon } from "./icon";

const SHOWN_MS = 6_000;
/** More than these would hide the page. */
const MOST = 3;

const Context = createContext<(text: string) => void>(() => undefined);

/** Says that something was done, and loads the page's data again. */
export const useOutcome = () => useContext(Context);

/**
 * Around a page with actions. What was done appears in the corner, the newest on top. The button that was pressed may be
 * gone afterwards, so the focus goes to the sentence about it. It stays as long as the focus or the mouse is there.
 */
export function Outcome({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [done, setDone] = useState<{ id: number; text: string }[]>([]);
  return (
    <Context value={(text) => { setDone((now) => [...now, { id: (now.at(-1)?.id ?? 0) + 1, text }].slice(-MOST)); router.refresh(); }}>
      {done.length > 0 && <ol aria-label="What was done" className="toasts">{done.map(({ id, text }) => <Note key={id} text={text} onGone={() => setDone((now) => now.filter((one) => one.id !== id))} />)}</ol>}
      {children}
    </Context>
  );
}

function Note({ text, onGone }: { text: string; onGone: () => void }) {
  const note = useRef<HTMLParagraphElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    note.current?.focus();
    return () => clearTimeout(timer.current);
  }, []);
  const stay = () => clearTimeout(timer.current);
  const go = () => {
    stay();
    timer.current = setTimeout(onGone, SHOWN_MS);
  };
  return (
    <li className="toast" onFocus={stay} onBlur={go} onPointerEnter={stay} onPointerLeave={(event) => { if (!event.currentTarget.contains(document.activeElement)) go(); }}>
      <CheckMark />
      <p ref={note} role="status" tabIndex={-1}>{text}</p>
      <button type="button" aria-label="Close" onClick={onGone}><Icon name="close" /></button>
    </li>
  );
}
