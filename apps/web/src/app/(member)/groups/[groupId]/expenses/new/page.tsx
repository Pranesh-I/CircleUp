import type { Metadata } from "next";
import Link from "@/components/link";
import { Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { CURRENCIES } from "@/lib/money";
import { openOr } from "@/server/closed";
import { asMember } from "@/server/member";
import { ExpenseForm } from "../expense-form";
import { loadPeople } from "../people";

export const metadata: Metadata = { title: "Add an expense" };

export default async function NewExpensePage({ params }: PageProps<"/groups/[groupId]/expenses/new">) {
  const { groupId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/expenses`;
  const { me, people, currency, isActive } = await asMember(`${back}/new`, (api) => openOr(back, async () => {
    const inGroup = { params: { path: { groupId } } };
    const [{ account }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", inGroup))]);
    if (!account || !group) throw new Error("the API returned no group or account");
    if (group.status !== "GROUP_STATUS_ACTIVE") return { me: account.accountId, people: [], currency: "", isActive: false };
    const [people, { currencyCode }] = await Promise.all([loadPeople(api, groupId, account), unwrap(api.GET("/v1/groups/{groupId}/balances", inGroup))]);
    return { me: account.accountId, people, currency: currencyCode, isActive: true };
  }));
  const nameOf = new Intl.DisplayNames("en", { type: "currency" });
  return (
    <>
      <p className="mb-3"><Link href={back} className="text-accent underline">Back to expenses</Link></p>
      <PageHeader title="Add an expense" />
      <Card>
        {isActive ? <ExpenseForm groupId={groupId} me={me} people={people} currency={currency || undefined} currencies={CURRENCIES.map((code) => ({ code, name: nameOf.of(code) ?? code }))} />
        : <p>Expenses can be added while the group is active.</p>}
      </Card>
    </>
  );
}
