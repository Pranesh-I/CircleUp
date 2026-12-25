import type { Metadata } from "next";
import { Filter } from "@/components/filter";
import Link from "@/components/link";
import { NotAllowed } from "@/components/not-allowed";
import { Table } from "@/components/table";
import { Notice, PageHeader, Pagination } from "@/components/ui";
import { type Schemas, unwrap } from "@/lib/api/client";
import { accountsIn, describeOperation, groupIn, targetOf } from "@/lib/audit";
import { formatTime } from "@/lib/format";
import { withQuery } from "@/lib/return-to";
import { asAdmin, unlessRefused } from "@/server/admin";
import { loadGroupNames, loadNames } from "@/server/names";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "Audit log" };

const PAGE_SIZE = 25;

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const query = await searchParams;
  const text = (name: string) => (typeof query[name] === "string" ? query[name] : "");
  const [organizationId, targetId, pageToken] = [text("organization"), text("about"), text("page")];
  const found = await asAdmin(withQuery("/audit", query), async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([
      unwrap(api.GET("/v1/admin/audit", { params: { query: { pageSize: PAGE_SIZE, ...(organizationId && { organizationId }), ...(targetId && { targetId }), ...(pageToken && { pageToken }) } } })),
      administeredOrganizations(api, admin),
    ]));
    if (!loaded) return undefined;
    const [{ entries, nextPageToken }, organizations] = loaded;
    const [nameOf, groupOf] = await Promise.all([loadNames(api, admin, entries.flatMap(accountsIn)), loadGroupNames(api, entries.flatMap((e) => groupIn(e) ?? []))]);
    return { entries, nextPageToken, organizations, isPlatform: admin.isPlatform, nameOf, groupOf };
  });
  if (!found) return <NotAllowed />;
  const { entries, nextPageToken, organizations, isPlatform, nameOf, groupOf } = found;
  const filter = { ...(organizationId && { organization: organizationId }), ...(targetId && { about: targetId }) };

  function about(entry: Schemas["AuditEntry"]): string {
    const groupId = groupIn(entry);
    const group = groupId && groupOf(groupId);
    switch (targetOf(entry.operation)) {
      case "account": return nameOf(entry.targetId);
      case "group": return group ?? "";
      case "rules": return "A version of the rules";
      case "report": return `Report ${entry.targetId.slice(0, 8)}`;
      case "photo": return entry.reportId ? `The photo of report ${entry.reportId.slice(0, 8)}` : `A photo${group ? ` in ${group}` : ""}`;
      case "call": return `A call${group ? ` in ${group}` : ""}`;
      default: return entry.targetId.slice(0, 8);
    }
  }

  return (
    <>
      <PageHeader title="Audit log">
        Who did what, when and why. Newest first. Nobody can change or delete an entry. Actions on accounts and organizations can take a moment to appear.
      </PageHeader>
      {(organizations.length > 1 || isPlatform) && organizations.length > 0 && (
        <Filter key={organizationId} path="/audit" keep={targetId ? { about: targetId } : {}} fields={[{ name: "organization", label: "Organization", value: organizationId, options: [{ value: "", label: "All" }, ...organizations.map((o) => ({ value: o.organizationId, label: o.name }))] }]} />
      )}
      {targetId && <Notice>Only entries about one person, group or thing. <Link href={withQuery("/audit", organizationId ? { organization: organizationId } : {})} className="font-medium underline">Show all entries</Link></Notice>}
      {entries.length === 0 && <p>{targetId || organizationId || pageToken ? "There is no entry for this choice." : "Nothing has been written to the audit log yet."}</p>}
      {entries.length > 0 && (
        <Table
          label="Audit log" columns={["What", "About", "Who", "When", "Why"]}
          rows={entries.map((entry) => ({
            key: entry.entryId,
            cells: [
              describeOperation(entry.operation),
              targetId ? about(entry) : <Link key="about" href={withQuery("/audit", { ...filter, about: entry.targetId })} aria-label={`${about(entry)}: show only entries about this`} className="inline-flex min-h-11 items-center text-accent underline lg:-my-2.5">{about(entry)}</Link>,
              nameOf(entry.actorAccountId), formatTime(entry.createTime), entry.reason || <span key="none" className="text-muted">No reason recorded</span>,
            ],
          }))}
        />
      )}
      <Pagination path="/audit" query={filter} current={pageToken || undefined} next={nextPageToken} />
    </>
  );
}
