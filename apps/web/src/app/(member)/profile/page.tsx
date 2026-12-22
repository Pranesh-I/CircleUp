import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { signInPath } from "@/lib/return-to";
import { currentSession } from "@/server/session";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  if (!(await currentSession())) redirect(signInPath("/profile"));
  return <PageHeader title="Profile" />;
}
