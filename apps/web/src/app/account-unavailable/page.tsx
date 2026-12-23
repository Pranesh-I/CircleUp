import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { signInPath } from "@/lib/return-to";
import { accountState } from "@/server/member";

export const metadata: Metadata = { title: "Account not active" };

export default async function AccountUnavailablePage() {
  const state = await accountState();
  if (state === "signed-out") redirect(signInPath("/"));
  if (state !== "inactive") redirect("/");
  return (
    <PageHeader title="This account is not active">
      It was suspended or deleted, so you cannot use CircleUp with it. If you think this is a mistake, contact the organization that invited you.
    </PageHeader>
  );
}
