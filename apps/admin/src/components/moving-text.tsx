"use client";

import { useEffect, useRef } from "react";
import { decode, roll } from "@/lib/motion";

/** An amount or a number whose digits roll when it appears and when it changes. */
export function Odometer({ children: text }: { children: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const before = useRef("");
  useEffect(() => {
    const stop = roll(box.current!, before.current, text);
    before.current = text;
    return stop;
  }, [text]);
  return <span ref={box} className="moving-text">{text}</span>;
}

/** A name that decodes itself once, when it appears. */
export function Decode({ children: text }: { children: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => decode(box.current!, text), [text]);
  return <span ref={box} className="moving-text">{text}</span>;
}
