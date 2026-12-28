import type { Metadata } from "next";
import Link from "@/components/link";
import { Table } from "@/components/table";
import { ButtonLink, Empty, PageHeader } from "@/components/ui";
import { formatTime } from "@/lib/format";
import { regionName } from "@/lib/rules";
import { asAdmin } from "@/server/admin";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "Organizations" };

export default async function OrganizationsPage() {
  const { organizations, isPlatform } = await asAdmin("/organizations", async (api, admin) => ({ organizations: await administeredOrganizations(api, admin), isPlatform: admin.isPlatform }));
  return (
    <>
      <PageHeader title="Organizations" action={isPlatform && <ButtonLink href="/organizations/new">New organization</ButtonLink>}>
        Members do not see organizations at the moment. Nobody needs one to register.
      </PageHeader>
      {organizations.length === 0 && <Empty icon="building">There is no organization yet.</Empty>}
      {organizations.length > 0 && (
        <Table
          label="Organizations" columns={["Name", "Region", "Members", "Created"]}
          rows={organizations.map((o) => ({
            key: o.organizationId,
            cells: [<Link key="name" href={`/organizations/${o.organizationId}`} className="inline-flex min-h-11 items-center break-words text-accent underline">{o.name}</Link>, regionName(o.region), o.memberCount, formatTime(o.createTime)],
          }))}
        />
      )}
    </>
  );
}
