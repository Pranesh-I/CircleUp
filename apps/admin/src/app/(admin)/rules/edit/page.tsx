import type { Metadata } from "next";
import { NotAllowed } from "@/components/not-allowed";
import { BackLink, PageHeader } from "@/components/ui";
import { formatTime } from "@/lib/format";
import { withQuery } from "@/lib/return-to";
import { rulesHref } from "@/lib/rules";
import { asAdmin, unlessRefused } from "@/server/admin";
import { loadNames } from "@/server/names";
import { loadRules, scopeIn } from "@/server/rules";
import { RuleEditor } from "./rule-editor";

export const metadata: Metadata = { title: "Change rules" };

export default async function EditRulesPage({ searchParams }: PageProps<"/rules/edit">) {
  const query = await searchParams;
  const found = await asAdmin(withQuery("/rules/edit", query), async (api, admin) => {
    const rules = await unlessRefused(loadRules(api, admin, scopeIn(query, admin)));
    if (!rules?.mayEdit) return undefined;
    const author = rules.active?.authorAccountId ?? "";
    return { ...rules, author: (await loadNames(api, admin, [author]))(author) };
  });
  if (!found) return <NotAllowed />;
  const { scope, name, active, inForce, wider, author } = found;
  return (
    <>
      <BackLink href={rulesHref(scope)}>Rules for {name}</BackLink>
      <PageHeader title={`Change the rules for ${name}`}>
        {scope.kind === "GLOBAL"
          ? "They count for all groups. Regions and organizations can only be stricter."
          : "They count together with the wider rules, and the stricter value wins. Leave a field empty to set nothing here."}
      </PageHeader>
      <RuleEditor
        key={`${scope.kind} ${scope.id}`} scope={scope} name={name} inForce={inForce} wider={wider}
        active={{ revision: active?.revision ?? "0", rules: active?.rules ?? {}, author, time: formatTime(active?.createTime), reason: active?.reason ?? "" }}
      />
    </>
  );
}
