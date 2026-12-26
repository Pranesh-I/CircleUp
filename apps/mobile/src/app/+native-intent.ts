import { keepLink } from "@/groups/links";

/** Every link that opens the app comes here first. The secret of an invitation goes no further. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const kind = keepLink(path);
  return kind === "invite" ? "/invite" : kind === "onboarding" ? "/register" : path;
}
