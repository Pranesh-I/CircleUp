import type { Metadata } from "next";
import { NotAllowed } from "@/components/not-allowed";
import { BackLink, PageHeader } from "@/components/ui";
import { asAdmin } from "@/server/admin";
import { NewOrganization } from "./new-organization";

export const metadata: Metadata = { title: "New organization" };

export default async function NewOrganizationPage() {
  const isPlatform = await asAdmin("/organizations/new", async (_, admin) => admin.isPlatform);
  if (!isPlatform) return <NotAllowed />;
  return (
    <>
      <BackLink href="/organizations">Organizations</BackLink>
      <PageHeader title="New organization">It starts without members. Invite the first ones, then make one of them its administrator.</PageHeader>
      <NewOrganization />
    </>
  );
}
