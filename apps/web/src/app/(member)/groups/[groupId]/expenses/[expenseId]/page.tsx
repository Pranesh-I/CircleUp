import type { Metadata } from "next";
import { Face } from "@/components/face";
import { BackLink, Badge, ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { Time } from "@/components/time";
import type { Schemas } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { formatMoney, toDecimal } from "@/lib/money";
import { loadExpense } from "./load";
import { VoidExpense } from "./void-expense";

export const metadata: Metadata = { title: "Expense" };

const METHODS: Partial<Record<Schemas["SplitMethod"], string>> = { SPLIT_METHOD_EQUAL: "Divided equally", SPLIT_METHOD_EXACT: "Divided by amount", SPLIT_METHOD_PERCENTAGE: "Divided by percentage" };

export default async function ExpensePage({ params }: PageProps<"/groups/[groupId]/expenses/[expenseId]">) {
  const { groupId, expenseId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/expenses`;
  const path = `${back}/${encodeURIComponent(expenseId)}`;
  const { me, expense, names, canVoid, canChange, hasFormerMember } = await loadExpense(path, groupId, expenseId);
  const nameOf = (id: string) => (id === me.accountId ? `${me.displayName} (you)` : names?.get(id) || "Unknown member");
  const isVoided = expense.status === "EXPENSE_STATUS_VOIDED";
  return (
    <>
      <BackLink href={back}>Back to expenses</BackLink>
      <PageHeader title={expense.description} action={isVoided && <Badge>Voided</Badge>}>
        {formatMoney(expense.amountMinor, expense.currencyCode)}, paid by {nameOf(expense.payerAccountId)} on {formatDate(expense.expenseTime)}
      </PageHeader>
      {isVoided && <Notice>This expense was voided. It no longer counts.</Notice>}
      <Card title={METHODS[expense.splitMethod] ?? "Shares"}>
        <ul className="divide-y divide-line">
          {expense.shares.map((share) => (
            <li key={share.accountId} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="flex min-w-0 items-center gap-3"><Face name={nameOf(share.accountId!)} /><span className="min-w-0 break-words">{nameOf(share.accountId!)}</span></span>
              <span>
                {expense.splitMethod === "SPLIT_METHOD_PERCENTAGE" && <span className="mr-3 text-muted">{toDecimal(BigInt(share.basisPoints ?? 0), 2)}%</span>}
                {formatMoney(share.amountMinor ?? "0", expense.currencyCode)}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm break-words text-muted">Added by {nameOf(expense.creatorAccountId)}, <Time at={expense.createTime} /></p>
      </Card>
      {canVoid && (
        <>
          {hasFormerMember && <Notice>Somebody in this expense has left the group, so it cannot be changed. You can void it and add a new one.</Notice>}
          <div className="flex flex-wrap gap-3">
            {canChange && <ButtonLink href={`${path}/edit`} variant="secondary">Change expense</ButtonLink>}
            <VoidExpense groupId={groupId} expenseId={expense.expenseId} description={expense.description} />
          </div>
        </>
      )}
    </>
  );
}
