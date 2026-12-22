import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { asMember } from "@/server/member";
import { CreateGroupForm } from "./create-group-form";

export const metadata: Metadata = { title: "Create a group" };

export default async function NewGroupPage() {
  const organizations = await asMember("/groups/new", async (api) => {
    const [me, list] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/organizations"))]);
    // Platform administrators see every organization, but may create groups only in their own.
    const mine = new Set(me.account?.organizations.map((o) => o.organizationId));
    return list.organizations.filter((o) => mine.has(o.organizationId)).map(({ organizationId, name }) => ({ organizationId, name }));
  });
  return (
    <>
      <PageHeader title="Create a group">You will be its owner. The group becomes active when a second person joins.</PageHeader>
      <Card><CreateGroupForm organizations={organizations} /></Card>
    </>
  );
}
