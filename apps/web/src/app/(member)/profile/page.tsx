import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { asMember } from "@/server/member";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const { account } = await asMember("/profile", (api) => unwrap(api.GET("/v1/me")));
  return <PageHeader title={account?.displayName} />;
}
