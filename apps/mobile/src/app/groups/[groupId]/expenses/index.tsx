import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef } from "react";
import { api } from "@/auth";
import { DebtList } from "@/expenses/debt-list";
import { CLOSED, describeBalance, loadExpenses } from "@/expenses/load";
import { Badge, Problem, Screen } from "@/expenses/parts";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { UNKNOWN } from "@/lib/people";
import { Button, Card, Empty, Face, Halves, Loading, Note, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Expenses() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const pages = useRef(1);
  const { data, error, reload } = useData(groupId, () => loadExpenses(api, groupId, pages.current));
  const more = useAction(async () => {
    pages.current += 1;
    await reload();
  });
  const me = data?.me.accountId;
  const book = typeof data?.book === "object" ? data.book : undefined;
  const nameOf = (id: string) => (id === me ? "You" : book?.names[id] || UNKNOWN);
  return (
    <Screen section="expenses" reload={reload}>
      <Halves options={["Who owes", "Add expense"]} current={0} onChoose={() => router.replace({ pathname: "/groups/[groupId]/expenses/new", params: { groupId } })} />
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {typeof data?.book === "string" && <Note>{`${CLOSED[data.book]} You can still settle your own debts.`}</Note>}
      {data && (
        <Card>
          <Text kind="heading">Your debts in this group</Text>
          <DebtList groups={[{ groupId, debts: data.debts }]} reload={reload} empty="You owe nothing here, and nobody owes you anything." />
          <Button kind="ordinary" label="All payments" onPress={() => router.push({ pathname: "/groups/[groupId]/expenses/payments", params: { groupId } })} />
        </Card>
      )}
      {book && (
        <Card>
          <Text kind="heading">Expenses</Text>
          {book.expenses.length === 0 && <Empty icon="expenses">There are no expenses yet.</Empty>}
          {book.expenses.map((expense) => (
            <Row
              key={expense.expenseId} title={expense.description}
              extra={`${formatMoney(expense.amountMinor, expense.currencyCode)}\n${nameOf(expense.payerAccountId)} paid, ${formatDate(expense.expenseTime)}`}
              end={expense.status === "EXPENSE_STATUS_VOIDED" && <Badge>Voided</Badge>}
              onPress={() => router.push({ pathname: "/groups/[groupId]/expenses/[expenseId]", params: { groupId, expenseId: expense.expenseId } })}
            />
          ))}
          {book.hasMore && <Button kind="ordinary" label="Show more" busyLabel="Loading" isBusy={more.isPending} onPress={() => void more.run(undefined)} />}
        </Card>
      )}
      {book?.currencyCode ? (
        <Card>
          <Text kind="heading">Balances</Text>
          {book.balances.map((balance) => (
            <Row
              key={balance.accountId} title={nameOf(balance.accountId)} extra={describeBalance(balance, me!, book.currencyCode)}
              face={<Face isColoured accountId={balance.accountId} name={balance.accountId === me ? data!.me.displayName : nameOf(balance.accountId)} />}
            />
          ))}
        </Card>
      ) : null}
      {book && book.suggested.length > 0 && (
        <Card>
          <Text kind="heading">Fewer payments</Text>
          <Text kind="extra">
            With these payments everybody would be even. This is only a suggestion: CircleUp records payments only between two people who directly owe
            each other, up to the amount shown under “Your debts”.
          </Text>
          {book.suggested.map((debt) => (
            <Text key={`${debt.debtorAccountId} ${debt.creditorAccountId}`}>
              {`${nameOf(debt.debtorAccountId)} → ${debt.creditorAccountId === me ? "you" : nameOf(debt.creditorAccountId)}: ${formatMoney(debt.amountMinor, book.currencyCode)}`}
            </Text>
          ))}
        </Card>
      )}
    </Screen>
  );
}
