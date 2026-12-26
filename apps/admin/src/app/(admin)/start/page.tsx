import type { Metadata } from "next";
import Link from "@/components/link";
import { Odometer } from "@/components/moving-text";
import { NotAllowed } from "@/components/not-allowed";
import { ButtonLink, Card, Empty, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { labelOf, REPORT_CATEGORY } from "@/lib/labels";
import { describeNumber, FEATURES, NUMBERS } from "@/lib/rules";
import { asAdmin, unlessRefused } from "@/server/admin";
import { loadGroupNames } from "@/server/names";
import { administeredOrganizations } from "@/server/organizations";
import { loadRules, scopeIn } from "@/server/rules";

export const metadata: Metadata = { title: "Overview" };

const PAGE = 100;
/** The API does not count. So more than one page is said as "at least so many", never guessed. */
const count = (items: unknown[], next: string) => ({ value: `${items.length}${next ? "+" : ""}`, isOne: items.length === 1 && !next });

/** What needs somebody, and what this person administers, so that a missing action or an empty list is no riddle. */
export default async function StartPage() {
  const found = await asAdmin("/start", async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([
      unwrap(api.GET("/v1/admin/reports", { params: { query: { pageSize: PAGE, status: "REPORT_STATUS_OPEN" } } })),
      unwrap(api.GET("/v1/admin/groups", { params: { query: { pageSize: PAGE, status: "GROUP_STATUS_ACTIVE" } } })),
      unwrap(api.GET("/v1/admin/accounts", { params: { query: { pageSize: PAGE, status: "ACCOUNT_STATUS_ACTIVE" } } })),
      unwrap(api.GET("/v1/admin/accounts", { params: { query: { pageSize: PAGE, status: "ACCOUNT_STATUS_SUSPENDED" } } })),
      loadRules(api, admin, scopeIn({}, admin)),
      admin.organizations.length > 0 ? administeredOrganizations(api, { ...admin, isPlatform: false }) : [],
    ]));
    if (!loaded) return undefined;
    const [reports, groups, active, suspended, rules, organizations] = loaded;
    const first = reports.reports.slice(0, 4);
    return {
      admin, rules, organizations, first, groupOf: await loadGroupNames(api, first.map((r) => r.groupId)),
      reports: count(reports.reports, reports.nextPageToken), groups: count(groups.groups, groups.nextPageToken),
      active: count(active.accounts, active.nextPageToken), suspended: count(suspended.accounts, suspended.nextPageToken),
    };
  });
  if (!found) return <NotAllowed />;
  const { admin, rules, organizations, first, groupOf, reports, groups, active, suspended } = found;
  const off = FEATURES.filter((feature) => rules.inForce[feature.key] === false).map((feature) => feature.label);
  const numbers = [
    { ...reports, href: "/reports", text: reports.isOne ? "report to review" : "reports to review", look: "colour-red" },
    { ...groups, href: "/groups?status=GROUP_STATUS_ACTIVE", text: groups.isOne ? "active group" : "active groups", look: "colour-yellow" },
    { ...active, href: "/accounts?status=ACCOUNT_STATUS_ACTIVE", text: active.isOne ? "active user" : "active users", look: "colour-teal" },
    { ...suspended, href: "/accounts?status=ACCOUNT_STATUS_SUSPENDED", text: suspended.isOne ? "user suspended" : "users suspended", look: "is-ink" },
  ];
  return (
    <>
      <PageHeader title="Overview">Hello, {admin.name}. {admin.isPlatform ? "You are a platform administrator." : "You are an administrator of an organization."}</PageHeader>
      <ul className="mb-5 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {numbers.map(({ href, value, text, look }) => <li key={href}><Link href={href} className={`number ${look}`}><b><Odometer>{value}</Odometer></b> {text}</Link></li>)}
      </ul>
      <div className="grid items-start gap-x-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="min-w-0">
          <Card title="Needs you">
            {first.length === 0 && <Empty icon="flag">Nothing is waiting. New reports appear here.</Empty>}
            <ul>
              {first.map((report) => (
                <li key={report.reportId} className="flex items-center gap-4 border-t border-line py-2 first:border-0">
                  <div className="min-w-0 flex-1 break-words"><p className="font-medium">{labelOf(REPORT_CATEGORY, report.category).text}</p><p className="text-sm text-muted">{groupOf(report.groupId)}, {formatTime(report.createTime)}</p></div>
                  <Link href={`/reports/${report.reportId}`} aria-label={`Open the report about ${groupOf(report.groupId)}`} className="inline-flex min-h-11 items-center px-2 font-medium underline">Open</Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="What you administer">
            <ul className="list-disc space-y-1 pl-5">
              {admin.isPlatform && <li>CircleUp as a whole: the rules for everybody and for regions, all users, groups and organizations, and reports from groups without an organization</li>}
              {organizations.map((o) => <li key={o.organizationId}><strong className="font-medium">{o.name}</strong>: its rules, members, groups and reports</li>)}
            </ul>
          </Card>
        </div>
        <Card title="Rules in force">
          <p className="mb-2 text-sm text-muted">For {rules.name}.{rules.scope.kind === "GLOBAL" && " A region or an organization can be stricter."}</p>
          <dl className="mb-4">
            {[...NUMBERS.map((rule) => [rule.label, describeNumber(rule, rules.inForce)] as const), ["Features off", off.join(", ") || "None"] as const].map(([name, value]) => (
              <div key={name} className="flex justify-between gap-4 py-1"><dt>{name}</dt><dd className="text-right font-medium">{value}</dd></div>
            ))}
          </dl>
          <div className="grid"><ButtonLink href="/rules">{rules.mayEdit ? "See and change rules" : "See the rules"}</ButtonLink></div>
        </Card>
      </div>
    </>
  );
}
