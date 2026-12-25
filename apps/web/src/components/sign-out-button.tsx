"use client";

import { useState } from "react";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { useCsrfToken } from "./session";
import { useSharing } from "./sharing";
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
    <div className="flex flex-wrap items-center gap-3">
      {state === "failed" && <span role="alert" className="text-sm text-danger">You are still signed in. Reload the page and try again.</span>}
      {state === "sharing" && <span role="alert" className="text-sm text-danger">We could not stop sharing your location. Try to stop it, or sign out anyway.</span>}
      <Button variant="secondary" onClick={signOut} disabled={state === "pending"}>{state === "sharing" ? "Sign out anyway" : "Sign out"}</Button>
    </div>
  );
}
