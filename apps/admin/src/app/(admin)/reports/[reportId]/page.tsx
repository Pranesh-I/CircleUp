import type { Metadata } from "next";
import { Facts } from "@/components/facts";
import Link from "@/components/link";
import { NotAllowed } from "@/components/not-allowed";
import { Outcome } from "@/components/outcome";
import { Person } from "@/components/person";
import { Status } from "@/components/status";
import { BackLink, ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { labelOf, REPORT_CATEGORY, REPORT_STATUS, REPORT_SUBJECT } from "@/lib/labels";
import { asAdmin, unlessRefused } from "@/server/admin";
import { config } from "@/server/config";
import { loadGroupNames, loadNames } from "@/server/names";
import { Decision } from "./decision";
import { ReportedPhoto } from "./reported-photo";

export const metadata: Metadata = { title: "Report" };

export default async function ReportPage({ params }: PageProps<"/reports/[reportId]">) {
  const { reportId } = await params;
  const found = await asAdmin(`/reports/${encodeURIComponent(reportId)}`, async (api, admin) => {
    const loaded = await unlessRefused(unwrap(api.GET("/v1/admin/reports/{reportId}", { params: { path: { reportId } } })));
    if (!loaded?.report) return undefined;
    const { report } = loaded;
    const people = [report.reporterAccountId, ...(report.subject === "REPORT_SUBJECT_ACCOUNT" ? [report.subjectId] : [])];
    const [nameOf, groupOf] = await Promise.all([loadNames(api, admin, people), loadGroupNames(api, [report.groupId])]);
    return { report, nameOf, groupOf };
  });
  if (!found) return <NotAllowed />;
  const { report, nameOf, groupOf } = found;
  const isPhoto = report.subject === "REPORT_SUBJECT_PHOTO";
  const isOpen = report.status === "REPORT_STATUS_OPEN" || report.status === "REPORT_STATUS_REVIEWING";
  const person = (accountId: string) => <Person accountId={accountId} name={nameOf(accountId)} isOpen={nameOf.knows(accountId)} />;
  return (
    <Outcome key={reportId}>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader title={`Report: ${labelOf(REPORT_CATEGORY, report.category).text}`} />
      <Card title="What was reported">
        <Facts facts={[
          ["Status", <Status key="status" {...labelOf(REPORT_STATUS, report.status)} />],
          ["Reported", report.subject === "REPORT_SUBJECT_ACCOUNT" ? person(report.subjectId) : labelOf(REPORT_SUBJECT, report.subject).text],
          ["Group", <Link key="group" href={`/groups/${report.groupId}`} className="inline-flex min-h-11 items-center text-accent underline">{groupOf(report.groupId)}</Link>],
          ["What they wrote", report.details ? <span className="whitespace-pre-line">{report.details}</span> : "Nothing"],
          ["Reported by", person(report.reporterAccountId)],
          ["When", formatTime(report.createTime)],
          ["Closed", !isOpen && formatTime(report.resolveTime)],
          ["Decision", !isOpen && report.resolution],
        ]} />
        {report.subject === "REPORT_SUBJECT_EVENT" && <Notice>Administrators cannot look into events. You can suspend the group or, as a platform administrator, an account.</Notice>}
      </Card>
      {/* Gone as soon as the report is closed: then nobody may look at the photo any more. */}
      {isPhoto && isOpen && <Card title="The photo"><ReportedPhoto reportId={reportId} canShow={!!config().storageOrigin} /></Card>}
      <Card title="What you can do">
        {isOpen ? <Decision reportId={reportId} status={report.status} isPhoto={isPhoto} /> : <Notice>This report is closed and cannot be opened again.{isPhoto && " Its photo cannot be looked at any more."}</Notice>}
        <div className="mt-3 flex flex-wrap gap-3">
          {isPhoto && <ButtonLink href={`/audit?about=${report.subjectId}`} variant="secondary">Audit log of the photo</ButtonLink>}
          {!isOpen && <ButtonLink href={`/audit?about=${reportId}`} variant="secondary">Audit log of this report</ButtonLink>}
        </div>
      </Card>
    </Outcome>
  );
}
