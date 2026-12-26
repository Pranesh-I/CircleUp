"use client";

import { useState } from "react";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { useCsrfToken } from "./session";
import { useSharing } from "./sharing";
import { Icon } from "./icon";
import { Button } from "./ui";

export function SignOutButton() {
  const csrfToken = useCsrfToken();
  const { stopAll } = useSharing();
  const [state, setState] = useState<"idle" | "pending" | "failed" | "sharing">("idle");

  async function signOut() {
    setState("pending");
    // Otherwise the last position would stay visible until its time is up. A second click signs out anyway.
    if (state !== "sharing" && !(await stopAll())) return setState("sharing");
    try {
      const response = await fetch("/auth/logout", { method: "POST", headers: { [CSRF_HEADER]: csrfToken } });
      if (!response.ok) throw new Error("not signed out");
      const { redirectTo } = (await response.json()) as { redirectTo: string };
      sessionStorage.clear(); // May hold an invitation meant for this person.
      window.location.assign(redirectTo); // A full load also drops everything cached in memory.
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="sign-out">
      {(state === "failed" || state === "sharing") && (
        <p role="alert" className="sign-out-problem">
          {state === "failed" ? "You are still signed in. Reload the page and try again." : "We could not stop sharing your location. Try to stop it, or sign out anyway."}
        </p>
      )}
      <Button className="menu-item" onClick={signOut} disabled={state === "pending"}><Icon name="leave" /><span className="menu-label">{state === "sharing" ? "Sign out anyway" : "Sign out"}</span></Button>
    </div>
  );
}
