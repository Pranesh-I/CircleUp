import type { Metadata } from "next";
import { Filter } from "@/components/filter";
import Link from "@/components/link";
import { NotAllowed } from "@/components/not-allowed";
import { Status } from "@/components/status";
import { Table } from "@/components/table";
import { PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { labelOf, optionsOf, REPORT_CATEGORY, REPORT_STATUS, REPORT_SUBJECT, valueIn } from "@/lib/labels";
import { textIn, withQuery } from "@/lib/return-to";
import { asAdmin, unlessRefused } from "@/server/admin";
import { loadGroupNames } from "@/server/names";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "Reports" };

const ALL = "all";

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const query = await searchParams;
  const [organizationId, pageToken] = [textIn(query, "organization"), textIn(query, "page")];
  const isAll = textIn(query, "status") === ALL;
  const status = isAll ? undefined : valueIn(REPORT_STATUS, textIn(query, "status")) ?? "REPORT_STATUS_OPEN";
  const found = await asAdmin(withQuery("/reports", query), async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([
      unwrap(api.GET("/v1/admin/reports", { params: { query: { pageSize: 25, ...(status && { status }), ...(organizationId && { organizationId }), ...(pageToken && { pageToken }) } } })),
      // Only of these are the reports theirs to handle, also for a platform administrator.
      administeredOrganizations(api, { ...admin, isPlatform: false }),
    ]));
    return loaded && { ...loaded[0], organizations: loaded[1], admin, groupOf: await loadGroupNames(api, loaded[0].reports.map((r) => r.groupId)) };
  });
  if (!found) return <NotAllowed />;
  const { reports, nextPageToken, organizations, admin, groupOf } = found;
  const filter = { status: status ?? ALL, ...(organizationId && { organization: organizationId }) };
  return (
    <>
      <PageHeader title="Reports">
        {admin.isPlatform ? `Reports from groups without an organization${organizations.length > 0 ? ", and from the organizations that you administer" : ""}. Other organizations handle their own.` : "Reports from the groups of your organization."} Newest first.
      </PageHeader>
      <Filter
        key={JSON.stringify(filter)} path="/reports"
        fields={[
          { name: "status", label: "Status", value: filter.status, options: [...optionsOf(REPORT_STATUS), { value: ALL, label: "All" }] },
          ...(organizations.length > 1 || (admin.isPlatform && organizations.length > 0) ? [{ name: "organization", label: "Organization", value: organizationId, options: [{ value: "", label: "All" }, ...organizations.map((o) => ({ value: o.organizationId, label: o.name }))] }] : []),
        ]}
      />
      {reports.length === 0 && <p>{isAll ? "Nothing has been reported yet." : "There is no report with this status."}</p>}
      {reports.length > 0 && (
        <Table
          label="Reports" columns={["Reported", "Why", "Group", "Status", "When"]}
          rows={reports.map((report) => ({
            key: report.reportId,
            cells: [
              <Link key="subject" href={`/reports/${report.reportId}`} aria-label={`${labelOf(REPORT_SUBJECT, report.subject).text}, in ${groupOf(report.groupId)}: open the report`} className="inline-flex min-h-11 items-center text-accent underline">{labelOf(REPORT_SUBJECT, report.subject).text}</Link>,
              labelOf(REPORT_CATEGORY, report.category).text, groupOf(report.groupId), <Status key="status" {...labelOf(REPORT_STATUS, report.status)} />, formatTime(report.createTime),
            ],
          }))}
        />
      )}
      <Pagination path="/reports" query={filter} current={pageToken || undefined} next={nextPageToken} />
    </>
  );
}
