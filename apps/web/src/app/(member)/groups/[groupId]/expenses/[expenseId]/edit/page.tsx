import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackLink, Card, PageHeader } from "@/components/ui";
import { ExpenseForm } from "../../expense-form";
import { loadExpense } from "../load";

export const metadata: Metadata = { title: "Change an expense" };

export default async function EditExpensePage({ params }: PageProps<"/groups/[groupId]/expenses/[expenseId]/edit">) {
  const { groupId, expenseId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/expenses/${encodeURIComponent(expenseId)}`;
  const { me, expense, people, canChange } = await loadExpense(`${back}/edit`, groupId, expenseId);
  if (!canChange) redirect(back); // Which says why.
  return (
    <>
      <BackLink href={back}>Back to the expense</BackLink>
      <PageHeader title="Change an expense">Debts are corrected. What was already paid stays recorded.</PageHeader>
      <Card><ExpenseForm groupId={groupId} me={me.accountId} people={people} currency={expense.currencyCode} currencies={[]} expense={expense} /></Card>
    </>
  );
}
