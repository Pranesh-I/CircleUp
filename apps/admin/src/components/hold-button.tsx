"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "./button";
import { VARIANTS } from "./variants";

/** Long enough to think again. The same time as the filling of .hold in globals.css. */
export const HOLD_MS = 800;

/**
 * For what cannot be undone: it must be held until it is full. A keyboard or a screen reader presses it once,
 * because holding is not possible there, and the dialog around it has already asked.
 */
export function HoldButton({ disabled, isWorking, onHeld, children }: { disabled: boolean; isWorking?: boolean; onHeld: () => void; children: ReactNode }) {
  const [isHeld, setHeld] = useState(false);
  const [wasShort, setShort] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (disabled) return <Button variant="danger" disabled isWorking={isWorking}>{children}</Button>;

  function stop() {
    clearTimeout(timer.current);
    setHeld(false);
  }
  return (
    <span className="hold-frame">
      <Button
        variant="danger" className={`${VARIANTS.danger} hold ${isHeld ? "is-held" : ""}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          setShort(false);
          setHeld(true);
          timer.current = setTimeout(() => { setHeld(false); onHeld(); }, HOLD_MS);
        }}
        onPointerUp={() => { if (isHeld) setShort(true); stop(); }}
        onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => { if (event.detail === 0) onHeld(); }}
      >
        <span>{children}</span>
      </Button>
      <span role="status" className="hold-hint text-sm text-muted">{wasShort ? "Hold it longer" : "Press and hold"}</span>
    </span>
  );
}
