import { useLocalSearchParams } from "expo-router";
import { api } from "@/auth";
import { ExpenseForm } from "@/expenses/expense-form";
import { CLOSED, loadExpense } from "@/expenses/load";
import { Problem, Screen } from "@/expenses/parts";
import { useFormData } from "@/expenses/use-form-data";
import { ErrorNote, Loading, Note, Text } from "@/ui/parts";

export default function EditExpense() {
  const { groupId, expenseId } = useLocalSearchParams<{ groupId: string; expenseId: string }>();
  const { data, turn, error, reload, startAgain, isStarting, startError } = useFormData(`${groupId} ${expenseId}`, () => loadExpense(api, groupId, expenseId));
  return (
    <Screen title="Change an expense">
      <Problem error={error} messages={CLOSED} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && !data.canChange && <Note>This expense cannot be changed. Only the person who added it can do that, while it is not voided and everybody in it is still in the group.</Note>}
      {data?.canChange && (
        <>
          <Text kind="extra">Debts are corrected. What was already paid stays recorded.</Text>
          <ExpenseForm
            key={turn} groupId={groupId} me={data.me.accountId} people={data.people} currency={data.expense.currencyCode} expense={data.expense}
            onStartAgain={startAgain} isStarting={isStarting}
          />
        </>
      )}
      <ErrorNote error={startError} messages={CLOSED} />
    </Screen>
  );
}
