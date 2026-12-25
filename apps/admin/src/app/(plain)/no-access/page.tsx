import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { PageHeader } from "@/components/ui";
import { signInPath } from "@/lib/return-to";
import { accountState } from "@/server/admin";

export const metadata: Metadata = { title: "No access" };

const TEXTS = {
  "no-role": ["You are no administrator", "This account administers neither CircleUp nor one of its organizations. If it should, ask an administrator of your organization."],
  unregistered: ["You are no administrator", "This sign-in has no CircleUp account. Register in the member app first. Then an administrator can give you the role."],
  inactive: ["This account is not active", "It was suspended or deleted, so it cannot administer anything. If you think this is a mistake, contact another administrator."],
} as const;

export default async function NoAccessPage() {
  const state = await accountState();
  if (state === "signed-out") redirect(signInPath("/start"));
  if (state === "admin") redirect("/start");
  const [title, text] = TEXTS[state];
  return (
    <>
      <PageHeader title={title}>{text}</PageHeader>
      <p className="mb-3 text-muted">To use another account, sign out first.</p>
      <SignOutButton />
    </>
  );
}
