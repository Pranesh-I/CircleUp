import { CSRF_HEADER } from "@/lib/api/csrf";

/** Sign out here. Returns where to go next, which also signs out at the provider. Throws if the person is still signed in. */
export async function endSession(csrfToken: string): Promise<string> {
  const response = await fetch("/auth/logout", { method: "POST", headers: { [CSRF_HEADER]: csrfToken } });
  if (!response.ok) throw new Error("not signed out");
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  sessionStorage.clear(); // May hold an invitation meant for this person.
  return redirectTo;
}
