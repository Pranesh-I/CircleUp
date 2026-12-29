"use client";

import { useEffect, useRef } from "react";
import { CheckMark } from "@/components/check-mark";

/** The button that was pressed is gone or has changed, so the focus comes here. */
export function Published({ revision }: { revision: string }) {
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => note.current?.focus(), []);
  return <p ref={note} role="status" tabIndex={-1} className="mb-4 flex items-center gap-3 rounded-md bg-tint px-4 py-3"><CheckMark /><span>Published. Version {revision} counts from now on, without a restart.</span></p>;
}
