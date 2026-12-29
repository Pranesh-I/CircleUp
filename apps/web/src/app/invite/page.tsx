import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { accountState } from "@/server/member";
import { InvitationFromLink } from "./invitation-from-link";

export const metadata: Metadata = { title: "Invitation" };

export default async function InvitePage() {
  const state = await accountState();
  if (state === "inactive") redirect("/account-unavailable");
  return <InvitationFromLink state={state} />;
}
