import type { Metadata } from "next";
import { ChangeList } from "@/components/change-list";
import { NotAllowed } from "@/components/not-allowed";
import { Table } from "@/components/table";
import { BackLink, Badge, Empty, PageHeader, Pagination } from "@/components/ui";
import { type ApiClient, unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { withQuery } from "@/lib/return-to";
import { differences, rulesHref, type Scope } from "@/lib/rules";
import { asAdmin, unlessRefused } from "@/server/admin";
import { loadNames } from "@/server/names";
import { loadRules, scopeIn } from "@/server/rules";

export const metadata: Metadata = { title: "Earlier versions of the rules" };

const PAGE_SIZE = 20;

async function versions(api: ApiClient, { kind, id }: Scope, pageSize: number, pageToken?: string) {
  return unwrap(api.GET("/v1/admin/rules", { params: { query: { scope: `RULE_SCOPE_${kind}`, ...(id && { scopeId: id }), pageSize, pageToken } } }));
}

export default async function RuleHistoryPage({ searchParams }: PageProps<"/rules/history">) {
  const query = await searchParams;
  const current = typeof query.page === "string" ? query.page : undefined;
  const found = await asAdmin(withQuery("/rules/history", query), async (api, admin) => {
    const scope = scopeIn(query, admin);
    const loaded = await unlessRefused(Promise.all([loadRules(api, admin, scope), versions(api, scope, PAGE_SIZE, current)]));
    if (!loaded) return undefined;
    const [rules, { revisions, nextPageToken }] = loaded;
    // The last one of this page is compared with the first one of the next.
    const older = nextPageToken ? (await versions(api, scope, 1, nextPageToken)).revisions : [];
    return { rules, revisions, older, nextPageToken, nameOf: await loadNames(api, admin, revisions.map((r) => r.authorAccountId)) };
  });
  if (!found) return <NotAllowed />;
  const { rules: { scope, name, active }, revisions, older, nextPageToken, nameOf } = found;
  const all = [...revisions, ...older];
  return (
    <>
      <BackLink href={rulesHref(scope)}>Rules for {name}</BackLink>
      <PageHeader title={`Earlier versions of the rules for ${name}`}>Newest first. All scopes share one series of numbers, so a number can be missing here. A version never changes.</PageHeader>
      {revisions.length === 0 && <Empty icon="rules">No rules have been set here yet.</Empty>}
      {revisions.length > 0 && (
        <Table
          label="Versions" columns={["Version", "Published", "By", "Reason", "What changed"]}
          rows={revisions.map((revision, i) => {
            const before = all[i + 1];
            const changes = differences(scope.kind, before?.rules ?? {}, revision.rules ?? {});
            return {
              key: revision.revisionId,
              cells: [
                <>{revision.revision}{revision.revision === active?.revision && <> <Badge>In force</Badge></>}</>, formatTime(revision.createTime), nameOf(revision.authorAccountId), revision.reason,
                !before && scope.kind === "GLOBAL" ? "The first version" : changes.length > 0 ? <ChangeList key="changes" changes={changes} /> : "No value that this app shows",
              ],
            };
          })}
        />
      )}
      <Pagination path="/rules/history" query={Object.fromEntries(new URL(rulesHref(scope), "http://app.invalid").searchParams)} current={current} next={nextPageToken} />
    </>
  );
}
