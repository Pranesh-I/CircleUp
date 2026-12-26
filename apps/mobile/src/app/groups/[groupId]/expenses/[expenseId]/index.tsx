import { useLocalSearchParams, useRouter } from "expo-router";
import { api } from "@/auth";
import { CLOSED, describeShare, loadExpense, splitTitle } from "@/expenses/load";
import { ConfirmAction, Problem, Screen } from "@/expenses/parts";
import { unwrap, withKey } from "@/lib/api/client";
import { formatDate, formatTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { UNKNOWN } from "@/lib/people";
import { Odometer } from "@/ui/motion";
import { Button, Card, Face, Loading, Note, Row, Text } from "@/ui/parts";
import { display, useColours } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { useData } from "@/ui/use-data";

export default function Expense() {
  const { groupId, expenseId } = useLocalSearchParams<{ groupId: string; expenseId: string }>();
  const router = useRouter();
  const colours = useColours();
  const { data, error, reload } = useData(`${groupId} ${expenseId}`, () => loadExpense(api, groupId, expenseId));
  const expense = data?.expense;
  const nameOf = (id: string) => (id === data?.me.accountId ? `${data.me.displayName} (you)` : data?.names[id] || UNKNOWN);
  return (
    <Screen title="Expense" reload={reload}>
      <Problem error={error} messages={CLOSED} onRetry={reload} />
      {!data && !error && <Loading />}
      {expense && (
        <>
          <Text kind="title">{expense.description}</Text>
          <Odometer style={{ fontFamily: display, fontSize: 34, lineHeight: 44, fontWeight: "800", color: colours.ink }}>{formatMoney(expense.amountMinor, expense.currencyCode)}</Odometer>
          <Text>{`Paid by ${nameOf(expense.payerAccountId)} on ${formatDate(expense.expenseTime)}`}</Text>
          {expense.status === "EXPENSE_STATUS_VOIDED" && <Note>This expense was voided. It no longer counts.</Note>}
          <Card>
          <Text kind="heading">{splitTitle(expense.splitMethod)}</Text>
          {expense.shares.map((share) => (
            <Row key={share.accountId} title={nameOf(share.accountId!)} extra={describeShare(share, expense)} face={<Face accountId={share.accountId!} name={nameOf(share.accountId!)} isColoured />} />
          ))}
          </Card>
          <Text kind="extra">{`Added by ${nameOf(expense.creatorAccountId)}, ${formatTime(expense.createTime)}`}</Text>
        </>
      )}
      {expense && data.canVoid && (
        <>
          {data.hasFormerMember && <Note>Somebody in this expense has left the group, so it cannot be changed. You can void it and add a new one.</Note>}
          {data.canChange && <Button kind="ordinary" label="Change expense" onPress={() => router.push({ pathname: "/groups/[groupId]/expenses/[expenseId]/edit", params: { groupId, expenseId } })} />}
          <ConfirmAction
            isHeld label="Void expense" title={`Void “${expense.description}”?`} confirm="Void" confirming="Voiding" onDone={() => { toast("The expense was voided."); void reload(); }} onRefused={() => void reload()}
            perform={(key) => unwrap(api.DELETE("/v1/groups/{groupId}/expenses/{expenseId}", { params: { path: { groupId, expenseId }, header: withKey(key) } }))}
          >
            It stays in the list, marked as voided, and its debts are taken back. If somebody has already paid their share, you will owe it back to them. This cannot be undone.
          </ConfirmAction>
        </>
      )}
    </Screen>
  );
}
