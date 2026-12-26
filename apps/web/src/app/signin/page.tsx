import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HardLink, Notice, PageHeader } from "@/components/ui";
import { Welcome } from "@/components/welcome";
import { loginHref, safeReturnTo } from "@/lib/return-to";
import { currentSession } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };

const REASONS: Record<string, string> = {
  expired: "Your session ended. Sign in again to continue.",
  denied: "Sign-in was cancelled.",
  stale: "That sign-in took too long or was opened in another tab. Try again.",
  failed: "We could not sign you in. Try again.",
  unavailable: "Sign-in is temporarily unavailable. Try again in a moment.",
};

export default async function SignInPage({ searchParams }: PageProps<"/signin">) {
  const { returnTo, reason } = await searchParams;
  const target = safeReturnTo(typeof returnTo === "string" ? returnTo : undefined);
  if (await currentSession()) redirect(target);
  const message = typeof reason === "string" && Object.hasOwn(REASONS, reason) ? REASONS[reason] : undefined;
  return (
    <Welcome>
      <PageHeader title="Sign in">You use the same CircleUp account on the web and in the mobile app.</PageHeader>
      {message && <Notice tone={reason === "expired" ? "info" : "danger"}>{message}</Notice>}
      <HardLink href={loginHref(target)}>Continue to sign in</HardLink>
    </Welcome>
  );
}
