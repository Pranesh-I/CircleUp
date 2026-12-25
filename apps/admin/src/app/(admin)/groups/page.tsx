import type { Metadata } from "next";
import { Filter } from "@/components/filter";
import Link from "@/components/link";
import { NotAllowed } from "@/components/not-allowed";
import { Status } from "@/components/status";
import { Table } from "@/components/table";
import { PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { GROUP_STATUS, labelOf, optionsOf, valueIn } from "@/lib/labels";
import { textIn, withQuery } from "@/lib/return-to";
import { asAdmin, unlessRefused } from "@/server/admin";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage({ searchParams }: PageProps<"/groups">) {
  const query = await searchParams;
  const [text, organizationId, pageToken] = [textIn(query, "q").trim().slice(0, 100), textIn(query, "organization"), textIn(query, "page")];
  const status = valueIn(GROUP_STATUS, textIn(query, "status"));
  const found = await asAdmin(withQuery("/groups", query), async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([
      unwrap(api.GET("/v1/admin/groups", { params: { query: { pageSize: 25, ...(text && { query: text }), ...(organizationId && { organizationId }), ...(status && { status }), ...(pageToken && { pageToken }) } } })),
      administeredOrganizations(api, admin),
    ]));
    return loaded && { ...loaded[0], organizations: loaded[1], admin };
  });
  if (!found) return <NotAllowed />;
  const { groups, nextPageToken, organizations, admin } = found;
  const names = new Map(organizations.map((o) => [o.organizationId, o.name]));
  const filter = { ...(text && { q: text }), ...(organizationId && { organization: organizationId }), ...(status && { status }) };
  const isFiltered = Object.keys(filter).length > 0;
  return (
    <>
      <PageHeader title="Groups">{admin.isPlatform ? "All groups. You see what a group is, not what its members share in it." : "The groups of what you administer. You see what a group is, not what its members share in it."}</PageHeader>
      <Filter
        key={JSON.stringify(filter)} path="/groups" action="Search"
        fields={[
          { name: "q", label: "Name", value: text },
          ...(organizations.length > 1 || admin.isPlatform ? [{ name: "organization", label: "Organization", value: organizationId, options: [{ value: "", label: "All" }, ...organizations.map((o) => ({ value: o.organizationId, label: o.name }))] }] : []),
          { name: "status", label: "Status", value: status ?? "", options: [{ value: "", label: "All" }, ...optionsOf(GROUP_STATUS)] },
        ]}
      />
      {/* Group looks through a limited number of groups at a time, so a page can be empty although there are more. */}
      {groups.length === 0 && <p>{nextPageToken ? "No group on this page fits. There is more to search: go to the next page." : isFiltered || pageToken ? "No group fits this search." : "There is no group yet."}</p>}
      {groups.length > 0 && (
        <Table
          label="Groups" columns={["Name", "Status", "Organization", "Members", "Created"]}
          rows={groups.map((group) => ({
            key: group.groupId,
            cells: [
              <Link key="name" href={`/groups/${group.groupId}`} className="inline-flex min-h-11 items-center break-words text-accent underline">{group.name}</Link>,
              <Status key="status" {...labelOf(GROUP_STATUS, group.status)} />, group.organizationId ? names.get(group.organizationId) ?? "Unknown" : "None", group.memberCount, formatTime(group.createTime),
            ],
          }))}
        />
      )}
      <Pagination path="/groups" query={filter} current={pageToken || undefined} next={nextPageToken} />
    </>
  );
}
