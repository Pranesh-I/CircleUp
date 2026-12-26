"use client";

import { useRef, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { endSession } from "@/components/end-session";
import { useCsrfToken } from "@/components/session";
import { useSharing } from "@/components/sharing";
import { Button, Notice } from "@/components/ui";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

const STILL_SHARING = "STILL_SHARING";

/** Ends every session of this account, in this browser last. */
export function SignOutEverywhere() {
  const csrfToken = useCsrfToken();
  const { stopAll } = useSharing();
  const isSure = useRef(false);
  const [hasFailed, setFailed] = useState(false);

  async function leave() {
    setFailed(false);
    try {
      window.location.assign(await endSession(csrfToken)); // A full load also drops everything cached in memory.
    } catch {
      setFailed(true);
    }
  }

  if (hasFailed) {
    return (
      <>
        <Notice tone="danger">You are signed out everywhere else, but we could not sign you out in this browser.</Notice>
        <Button onClick={() => void leave()}>Sign out here</Button>
      </>
    );
  }
  return (
    <ConfirmAction
      label="Sign out on all devices" title="Sign out on all devices?" confirm="Sign out everywhere" confirming="Signing out…"
      messages={{ [STILL_SHARING]: "We could not stop sharing your location, so others may still see your last position until the time is up. Press the button again to sign out anyway." }}
      perform={async (api, key) => {
        // Otherwise the last position would stay visible until its time is up. A second click signs out anyway.
        if (!isSure.current && !(await stopAll())) {
          isSure.current = true;
          throw new ApiError(400, STILL_SHARING, "Still sharing");
        }
        await unwrap(api.POST("/v1/me/sessions/revoke", { params: { header: withKey(key) } })).catch((error: unknown) => {
          // An earlier attempt whose answer got lost has worked: this session is refused as well.
          if (!(error instanceof ApiError && error.status === 401)) throw error;
        });
      }}
      onDone={() => void leave()}
    >
      <p>You are signed out on every phone and in every browser, and in this one too. You can sign in again at any time.</p>
      <p className="mt-2 text-sm">A phone may still ring for calls until CircleUp is opened on it.</p>
    </ConfirmAction>
  );
}
