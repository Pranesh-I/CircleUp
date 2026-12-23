"use client";

import { useSyncExternalStore } from "react";

/**
 * A secret from the fragment of an invitation link, such as /invite#token.
 *
 * Browsers do not send the fragment to any server, so it stays out of logs. It moves to
 * sessionStorage at once, which clears the address bar and survives signing in.
 */
export type LinkKind = "organization-invitation" | "group-invitation";

const storageKey = (kind: LinkKind) => `circleup:${kind}`;
const CHANGED = "circleup:link-token";

function capture(kind: LinkKind): void {
  const { hash, pathname, search } = window.location;
  if (hash.length < 2 || hash === "#main") return;
  let token = hash.slice(1);
  try {
    token = decodeURIComponent(token);
  } catch {
    // Keep it as it is; the server decides.
  }
  if (token.length <= 1024) sessionStorage.setItem(storageKey(kind), token);
  window.history.replaceState(window.history.state, "", pathname + search);
}

export function forgetLinkToken(kind: LinkKind): void {
  sessionStorage.removeItem(storageKey(kind));
  window.dispatchEvent(new Event(CHANGED));
}

/** Undefined until the browser has been asked; null when there is no token. */
export function useLinkToken(kind: LinkKind, captureFromUrl = true): string | null | undefined {
  return useSyncExternalStore(
    (notify) => {
      const update = () => {
        if (captureFromUrl) capture(kind);
        notify();
      };
      update();
      window.addEventListener("hashchange", update);
      window.addEventListener(CHANGED, notify);
      return () => {
        window.removeEventListener("hashchange", update);
        window.removeEventListener(CHANGED, notify);
      };
    },
    // While the token is still in the address bar, the answer is not known yet.
    () => (captureFromUrl && window.location.hash.length > 1 && window.location.hash !== "#main" ? undefined : sessionStorage.getItem(storageKey(kind))),
    () => undefined,
  );
}
