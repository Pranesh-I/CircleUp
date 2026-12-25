"use client";

import { useEffect, useRef } from "react";

/** The button that was pressed is gone or has changed, so the focus comes here. */
export function Published({ revision }: { revision: string }) {
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => note.current?.focus(), []);
  return <p ref={note} role="status" tabIndex={-1} className="mb-4 rounded-md bg-tint px-4 py-3">Published. Version {revision} counts from now on, without a restart.</p>;
}
