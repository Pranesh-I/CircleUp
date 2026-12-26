import type { Metadata } from "next";
import { NotAllowed } from "@/components/not-allowed";
import { Table } from "@/components/table";
import { ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { formatTime } from "@/lib/format";
import { withQuery } from "@/lib/return-to";
import { describeNumber, NUMBERS, PARTS, rulesHref, widerRules } from "@/lib/rules";
import { asAdmin, unlessRefused } from "@/server/admin";
import { loadNames } from "@/server/names";
import { loadRules, scopeIn } from "@/server/rules";
import { Features } from "./features";
import { Published } from "./published";
import { ScopePicker } from "./scope-picker";

export const metadata: Metadata = { title: "Rules" };

export default async function RulesPage({ searchParams }: PageProps<"/rules">) {
  const query = await searchParams;
  const found = await asAdmin(withQuery("/rules", query), async (api, admin) => {
    const rules = await unlessRefused(loadRules(api, admin, scopeIn(query, admin)));
    if (!rules) return undefined;
    const author = rules.active?.authorAccountId ?? "";
    return { ...rules, author: (await loadNames(api, admin, [author]))(author) };
  });
  if (!found) return <NotAllowed />;
  const { scope, name, active, inForce, wider, mayEdit, choices, author } = found;
  const isGlobal = scope.kind === "GLOBAL";
  const own = active?.rules ?? {};
  return (
    <>
      <PageHeader title={`Rules for ${name}`} action={mayEdit && <ButtonLink href={rulesHref(scope, "/edit")}>Change rules</ButtonLink>}>
        {active
          ? <>Version {active.revision}, published by {author} on {formatTime(active.createTime)}.<br />Reason: {active.reason}</>
          : "Nothing is set here. Only the wider rules count."}
      </PageHeader>
      {active && query.published === active.revision && <Published key={active.revision} revision={active.revision} />}
      {choices.length > 1 && <ScopePicker key={scope.id} choices={choices.map((choice) => ({ href: rulesHref(choice.scope), name: choice.name, kind: choice.scope.kind }))} chosen={rulesHref(scope)} />}
      {!mayEdit && <Notice>You can look at these rules. Only administrators of {name} can change them.</Notice>}
      <Card title="Features">
        {/* The key: a question about one scope must never stay open and be answered for another. */}
        <Features key={`${scope.kind} ${scope.id}`} scope={scope} name={name} active={active && { revision: active.revision, rules: own }} author={author} inForce={inForce} wider={wider} mayEdit={mayEdit} />
      </Card>
      <div className={isGlobal ? "grid gap-x-5 lg:grid-cols-2" : undefined}>{PARTS.map(({ part, title }) => (
        <Card key={part} title={title}>
          <Table
            label={title}
            columns={isGlobal ? ["Rule", "In force"] : ["Rule", "In force", "Set here", "Wider limit"]}
            rows={NUMBERS.filter((rule) => rule.part === part).map((rule) => {
              const limit = widerRules(rule.key, own, inForce, wider);
              return {
                key: rule.key,
                cells: [rule.label, <strong key="now" className="font-medium">{describeNumber(rule, inForce)}</strong>, ...(isGlobal ? [] : [describeNumber(rule, own, scope.kind), limit ? describeNumber(rule, limit) : "Not stricter than yours"])],
              };
            })}
          />
        </Card>
      ))}</div>
      <ButtonLink href={rulesHref(scope, "/history")} variant="secondary">Earlier versions</ButtonLink>
    </>
  );
}
