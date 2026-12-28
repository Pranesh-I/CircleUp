import type { Metadata } from "next";
import { Facts } from "@/components/facts";
import Link from "@/components/link";
import { NotAllowed } from "@/components/not-allowed";
import { Outcome } from "@/components/outcome";
import { Person } from "@/components/person";
import { Status } from "@/components/status";
import { Suspension } from "@/components/suspension";
import { Table } from "@/components/table";
import { BackLink, ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { GROUP_STATUS, labelOf } from "@/lib/labels";
import { regionName } from "@/lib/rules";
import { asAdmin, unlessRefused } from "@/server/admin";
import { loadNames } from "@/server/names";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "Group" };

export default async function GroupPage({ params }: PageProps<"/groups/[groupId]">) {
  const { groupId } = await params;
  const found = await asAdmin(`/groups/${encodeURIComponent(groupId)}`, async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([unwrap(api.GET("/v1/admin/groups/{groupId}", { params: { path: { groupId } } })), administeredOrganizations(api, admin)]));
    if (!loaded?.[0].group) return undefined;
    const [{ group, members }, organizations] = loaded;
    return { group, members, organizations, admin, nameOf: await loadNames(api, admin, members.map((m) => m.accountId)) };
  });
  if (!found) return <NotAllowed />;
  const { group, members, organizations, admin, nameOf } = found;
  const label = labelOf(GROUP_STATUS, group.status);
  const isClosed = group.status === "GROUP_STATUS_CLOSED";
  return (
    <Outcome key={groupId}>
      <BackLink href="/groups">Groups</BackLink>
      <PageHeader title={group.name}>{group.description}</PageHeader>
      <Card title="Details">
        <Facts facts={[
          ["Status", <><Status key="status" {...label} />{label.about && <span className="mt-1 block">{label.about}</span>}</>],
          ["Organization", !admin.isPlatform && (group.organizationId ? <Link href={`/organizations/${group.organizationId}`} className="inline-flex min-h-11 items-center text-accent underline">{organizations.find((o) => o.organizationId === group.organizationId)?.name ?? "Unknown"}</Link> : "None")],
          ["Region", regionName(group.region)],
          ["Created", formatTime(group.createTime)],
          ["Group ID", group.groupId],
        ]} />
      </Card>
      <Card title={members.length === 1 ? "1 member" : `${members.length} members`}>
        {members.length > 0 && (
          <Table
            label="Members" columns={["Name", "Role", "Joined"]}
            rows={members.map((m) => ({
              key: m.accountId,
              cells: [<Person key="name" accountId={m.accountId} name={nameOf(m.accountId)} isOpen={nameOf.knows(m.accountId)} />, m.role === "MEMBER_ROLE_OWNER" ? "Owner" : "Member", formatTime(m.joinTime)],
            }))}
          />
        )}
      </Card>
      <Card title="What you can do">
        {isClosed && <Notice>This group was closed for good. Nothing can be changed.</Notice>}
        <div className="flex flex-wrap gap-3">
          {!isClosed && <Suspension what="group" id={group.groupId} name={group.name} isSuspended={group.status === "GROUP_STATUS_SUSPENDED"} />}
          <ButtonLink href={`/audit?about=${group.groupId}`} variant="secondary">Audit log of this group</ButtonLink>
        </div>
      </Card>
    </Outcome>
  );
}
