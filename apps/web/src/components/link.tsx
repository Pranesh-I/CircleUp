"use client";

import NextLink, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { createPortal } from "react-dom";

/**
 * A link within the app that says when the next page is still loading: a line at the top, and the outline of a page
 * in place of the old one. The new page then takes over from the outline.
 *
 * Not a loading.tsx: that would send the page before its data is known, so that a missing page
 * answered 200 and an API failure became an uncaught error in the browser.
 */
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink {...props}>{children}<Pending /></NextLink>;
}

function Pending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  // Outside the link, so that it does not become part of the link's name.
  return (
    <>
      {createPortal(<p role="status" className="loading-line appear-late"><span className="sr-only">Loading…</span></p>, document.body)}
      {createPortal(<Skeleton />, document.getElementById("main") ?? document.body)}
    </>
  );
}

/** The outline of a page: a heading, and cards with rows. globals.css hides the old page behind it, and keeps the oval of a group. */
function Skeleton() {
  return (
    <div aria-hidden="true" className="skeleton-page appear-late">
      <span className="bone is-title" />
      {[0, 1].map((card) => <div key={card} className="skeleton-card">{[0, 1, 2].map((row) => <div key={row} className="skeleton-row"><span className="bone is-face" /><span className="bone" /></div>)}</div>)}
    </div>
  );
}
