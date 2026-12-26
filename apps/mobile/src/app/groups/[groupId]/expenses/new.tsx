import { useLocalSearchParams, useRouter } from "expo-router";
import { api } from "@/auth";
import { ExpenseForm } from "@/expenses/expense-form";
import { CLOSED, loadNewExpense } from "@/expenses/load";
import { Problem, Screen } from "@/expenses/parts";
import { useFormData } from "@/expenses/use-form-data";
import { ErrorNote, Halves, Loading, Note } from "@/ui/parts";

export default function NewExpense() {
  const router = useRouter();
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, turn, error, reload, startAgain, isStarting, startError } = useFormData(groupId, () => loadNewExpense(api, groupId));
  return (
    <Screen section="expenses">
      <Halves options={["Who owes", "Add expense"]} current={1} onChoose={() => router.replace({ pathname: "/groups/[groupId]/expenses", params: { groupId } })} />
      <Problem error={error} messages={CLOSED} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && (data.people.length ? <ExpenseForm key={turn} groupId={groupId} {...data} onStartAgain={startAgain} isStarting={isStarting} />
        : <Note>Expenses can be added while the group is active.</Note>)}
      <ErrorNote error={startError} messages={CLOSED} />
    </Screen>
  );
}
