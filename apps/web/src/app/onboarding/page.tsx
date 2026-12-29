import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { accountState } from "@/server/member";
import { Onboarding } from "./onboarding";

export const metadata: Metadata = { title: "Set up your account" };

export default async function OnboardingPage() {
  const state = await accountState();
  if (state === "active") redirect("/profile");
  if (state === "inactive") redirect("/account-unavailable");
  return <Onboarding signedIn={state === "unregistered"} />;
}
