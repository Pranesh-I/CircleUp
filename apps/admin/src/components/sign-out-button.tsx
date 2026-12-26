"use client";

import { useState } from "react";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { Icon } from "./icon";
import { useCsrfToken } from "./session";
import { Button } from "./ui";

export function SignOutButton({ isInMenu }: { isInMenu?: boolean }) {
  const csrfToken = useCsrfToken();
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");

  async function signOut() {
    setState("pending");
    try {
      const response = await fetch("/auth/logout", { method: "POST", headers: { [CSRF_HEADER]: csrfToken } });
      if (!response.ok) throw new Error("not signed out");
      const { redirectTo } = (await response.json()) as { redirectTo: string };
      window.location.assign(redirectTo); // A full load also drops everything cached in memory.
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {state === "failed" && <span role="alert" className="rounded-md bg-danger-tint px-3 py-2 text-sm text-danger">You are still signed in. Reload the page and try again.</span>}
      {isInMenu
        ? <Button className="menu-item" onClick={signOut} disabled={state === "pending"} isWorking={state === "pending"}><Icon name="leave" /><span className="menu-label">Sign out</span></Button>
        : <Button variant="secondary" onClick={signOut} disabled={state === "pending"}>Sign out</Button>}
    </div>
  );
}
