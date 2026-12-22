import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { signInPath } from "@/lib/return-to";
import { currentSession } from "@/server/session";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage() {
  if (!(await currentSession())) redirect(signInPath("/groups"));
  return <PageHeader title="Groups" />;
}
