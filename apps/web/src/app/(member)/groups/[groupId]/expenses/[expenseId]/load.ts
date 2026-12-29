import "server-only";
import { unwrap } from "@/lib/api/client";
import { openOr } from "@/server/closed";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { loadPeople } from "../people";

/** An expense, and what this person may do with it. Expense checks that again. */
export function loadExpense(path: string, groupId: string, expenseId: string) {
  return asMember(path, (api) => openOr(`/groups/${encodeURIComponent(groupId)}/expenses`, async () => {
    const [{ account }, { expense }] = await Promise.all([
      unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}/expenses/{expenseId}", { params: { path: { groupId, expenseId } } })),
    ]);
    if (!account || !expense) throw new Error("the API returned no expense or account");
    const concerned = [expense.payerAccountId, ...expense.shares.map((s) => s.accountId!)];
    const [people, names] = await Promise.all([loadPeople(api, groupId, account), loadNames(api, [...concerned, expense.creatorAccountId])]);
    const isMine = expense.creatorAccountId === account.accountId && expense.status === "EXPENSE_STATUS_ACTIVE";
    // Such an expense can be voided, but not changed: see docs/status/feat-expense.md.
    const hasFormerMember = concerned.some((id) => !people.some((p) => p.accountId === id));
    return { me: account, expense, people, names, canVoid: isMine, canChange: isMine && !hasFormerMember, hasFormerMember };
  }));
}
