"use client";

import NextLink, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { createPortal } from "react-dom";

/**
 * A link within the app that says when the next page is still loading.
 *
 * Not a loading.tsx: that would send the page before its data is known, so that a missing page
 * answered 200 and an API failure became an uncaught error in the browser.
 */
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink {...props}>{children}<Pending /></NextLink>;
}

function Pending() {
  const { pending } = useLinkStatus();
  // Outside the link, so that it does not become part of the link's name.
  return pending && createPortal(
    <p role="status" className="appear-late fixed inset-x-0 top-0 z-10 bg-accent py-1 text-center text-sm text-on-accent">Loading…</p>, document.body,
  );
}
