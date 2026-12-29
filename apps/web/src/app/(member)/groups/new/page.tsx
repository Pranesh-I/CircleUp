import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { asMember } from "@/server/member";
import { CreateGroupForm } from "./create-group-form";

export const metadata: Metadata = { title: "Create a group" };

export default async function NewGroupPage() {
  await asMember("/groups/new", (api) => unwrap(api.GET("/v1/me"))); // Leads somebody without an account to the registration.
  return (
    <>
      <PageHeader title="Create a group">You will be its owner. The group becomes active when a second person joins.</PageHeader>
      <Card><CreateGroupForm /></Card>
    </>
  );
}
