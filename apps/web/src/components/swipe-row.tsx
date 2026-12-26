"use client";

import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { EASE, isCalm } from "@/lib/motion";
import { Icon, type IconName } from "./icon";

const NEEDED_PX = 72;

/** On a touch screen, pulled to the left, it does what one of its buttons does as well. So nobody has to know about it. */
export function SwipeRow({ icon, onSwipe, children, className = "" }: { icon: IconName; onSwipe: () => void; children: ReactNode; className?: string }) {
  const row = useRef<HTMLDivElement>(null);
  const act = useEffectEvent(onSwipe);
  useEffect(() => {
    const [box, content] = [row.current!, row.current!.lastElementChild as HTMLElement];
    let start: { x: number; y: number; id: number } | undefined;
    let by = 0;
    const stop = new AbortController();
    const listen = (name: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", on: (event: PointerEvent) => void) => box.addEventListener(name, on, { signal: stop.signal });
    listen("pointerdown", (event) => { if (event.pointerType === "touch") start = { x: event.clientX, y: event.clientY, id: event.pointerId }; });
    listen("pointermove", (event) => {
      if (!start || event.pointerId !== start.id) return;
      const wanted = Math.min(0, event.clientX - start.x);
      if (by === 0 && wanted > -10) return;
      // The further it goes, the harder it gets.
      by = wanted > -NEEDED_PX ? wanted : -NEEDED_PX + (wanted + NEEDED_PX) / 4;
      content.style.transform = `translateX(${by}px)`;
      box.classList.toggle("is-far", by <= -NEEDED_PX);
      box.classList.add("is-pulled");
    });
    const end = (isDone: boolean) => {
      if (!start) return;
      const isFar = by <= -NEEDED_PX;
      if (by && !isCalm()) content.animate({ transform: [`translateX(${by}px)`, "none"] }, { duration: 260, easing: EASE });
      content.style.transform = "";
      box.classList.remove("is-pulled", "is-far");
      start = undefined;
      by = 0;
      if (isDone && isFar) act();
    };
    listen("pointerup", () => end(true));
    listen("pointercancel", () => end(false));
    return () => stop.abort();
  }, []);
  return (
    <div ref={row} className={`swipe-row ${className}`}>
      <span aria-hidden="true" className="swipe-action"><Icon name={icon} /></span>
      <div className="swipe-content">{children}</div>
    </div>
  );
}
