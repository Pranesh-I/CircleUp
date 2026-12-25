import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { absolute, formatMoney, toDecimal } from "@/lib/money";
import { loadNames, UNKNOWN } from "@/lib/people";
import { debtsIn } from "./debts";
import type { Person } from "./draft";
import { allMembers, closedReason, somePages } from "./pages";

type Me = Schemas["Account"];

/** Why the expenses of a group cannot be opened. */
export const CLOSED: Record<string, string> = {
  FEATURE_DISABLED: "Expenses are switched off for this group.",
  GROUP_NOT_ACTIVE: "The expenses of this group cannot be opened in its current state.",
};

/** The current members with names that can be told apart. Only they can take part in a new or changed expense. */
async function loadPeople(api: ApiClient, groupId: string, me: Me): Promise<Person[]> {
  const members = await allMembers(api, groupId);
  const names = await loadNames(api, members.map((m) => m.accountId));
  return members.map(({ accountId }) => ({ accountId, name: accountId === me.accountId ? `${me.displayName} (you)` : names[accountId] || `${UNKNOWN} ${accountId.slice(0, 4)}` }));
}

async function loadBook(api: ApiClient, groupId: string, pages: number) {
  const inGroup = { path: { groupId } };
  const [{ items: expenses, next }, { balances, currencyCode }, { debts: suggested }] = await Promise.all([
    somePages(pages, async (pageToken) => {
      const list = await unwrap(api.GET("/v1/groups/{groupId}/expenses", { params: { ...inGroup, query: { pageSize: 20, pageToken } } }));
      return { items: list.expenses, next: list.nextPageToken };
    }),
    unwrap(api.GET("/v1/groups/{groupId}/balances", { params: inGroup })),
    unwrap(api.GET("/v1/groups/{groupId}/debts", { params: inGroup })),
  ]);
  const names = await loadNames(api, [
    ...balances.map((b) => b.accountId), ...expenses.map((e) => e.payerAccountId), ...suggested.flatMap((d) => [d.debtorAccountId, d.creditorAccountId]),
  ]);
  return { expenses, hasMore: !!next, balances, currencyCode, suggested, names };
}

/** The list, everybody's balance and one's own debts. If the group's expenses are closed, one's own debts can still be settled. */
export async function loadExpenses(api: ApiClient, groupId: string, pages: number) {
  const [{ account }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }))]);
  if (!account || !group) throw new Error("the API returned no group or account");
  const [debts, book] = await Promise.all([
    unwrap(api.GET("/v1/me/obligations")).then(({ obligations }) => debtsIn(api, groupId, account.accountId, obligations)),
    loadBook(api, groupId, pages).catch((error: unknown) => {
      const reason = closedReason(error);
      if (reason) return reason;
      throw error;
    }),
  ]);
  return { me: account, isActive: group.status === "GROUP_STATUS_ACTIVE", debts, book };
}

/** An expense, and what this person may do with it. Expense checks that again. */
export async function loadExpense(api: ApiClient, groupId: string, expenseId: string) {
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
}

/** What the form for a new expense needs. No people: the group is not active. The first expense decides the group's currency. */
export async function loadNewExpense(api: ApiClient, groupId: string): Promise<{ me: string; people: Person[]; currency: string }> {
  const inGroup = { params: { path: { groupId } } };
  const [{ account }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", inGroup))]);
  if (!account || !group) throw new Error("the API returned no group or account");
  if (group.status !== "GROUP_STATUS_ACTIVE") return { me: account.accountId, people: [], currency: "" };
  const [people, { currencyCode }] = await Promise.all([loadPeople(api, groupId, account), unwrap(api.GET("/v1/groups/{groupId}/balances", inGroup))]);
  return { me: account.accountId, people, currency: currencyCode };
}

/** Everybody's payments. Somebody who has left the group gets only their own. */
export async function loadPayments(api: ApiClient, groupId: string, pages: number) {
  const [{ account }, { items: settlements, next }] = await Promise.all([
    unwrap(api.GET("/v1/me")),
    somePages(pages, async (pageToken) => {
      const list = await unwrap(api.GET("/v1/groups/{groupId}/settlements", { params: { path: { groupId }, query: { pageSize: 20, pageToken } } }));
      return { items: list.settlements, next: list.nextPageToken };
    }),
  ]);
  if (!account) throw new Error("the API returned no account");
  return { me: account.accountId, settlements, hasMore: !!next, names: await loadNames(api, settlements.flatMap((s) => [s.payerAccountId, s.payeeAccountId])) };
}

export function describeBalance({ accountId, netMinor }: Schemas["Balance"], me: string, currency: string): string {
  const net = BigInt(netMinor);
  if (net === 0n) return "Even";
  const [getsBack, owes] = accountId === me ? ["Get back", "Owe"] : ["Gets back", "Owes"];
  return `${net > 0n ? getsBack : owes} ${formatMoney(absolute(net), currency)}`;
}

/** "Ravi paid you INR 45.00" */
export function describePayment(s: Schemas["Settlement"], me: string, names: Record<string, string>): string {
  const isMine = s.payerAccountId === me || s.payeeAccountId === me;
  const nameOf = (id: string, mine: string) => (id === me ? mine : names[id] || (isMine && s.counterpartyDisplayName) || UNKNOWN);
  return `${nameOf(s.payerAccountId, "You")} paid ${nameOf(s.payeeAccountId, "you")} ${formatMoney(s.amountMinor, s.currencyCode)}`;
}

/** Clients must tolerate values added to the contract later. */
export const paymentStatus = (status: Schemas["SettlementStatus"]) => ({
  SETTLEMENT_STATUS_PROPOSED: "Not confirmed yet", SETTLEMENT_STATUS_CONFIRMED: "Confirmed", SETTLEMENT_STATUS_REJECTED: "Rejected", SETTLEMENT_STATUS_CANCELLED: "Withdrawn",
} as Partial<Record<Schemas["SettlementStatus"], string>>)[status] ?? "Unknown status";

export const splitTitle = (method: Schemas["SplitMethod"]) => ({
  SPLIT_METHOD_EQUAL: "Divided equally", SPLIT_METHOD_EXACT: "Divided by amount", SPLIT_METHOD_PERCENTAGE: "Divided by percentage",
} as Partial<Record<Schemas["SplitMethod"], string>>)[method] ?? "Shares";

/** "INR 33.33", or "INR 33.33 (33.33%)" */
export function describeShare(share: Schemas["Share"], { splitMethod, currencyCode }: Schemas["Expense"]): string {
  const amount = formatMoney(share.amountMinor ?? "0", currencyCode);
  return splitMethod === "SPLIT_METHOD_PERCENTAGE" ? `${amount} (${toDecimal(BigInt(share.basisPoints ?? 0), 2)}%)` : amount;
}
