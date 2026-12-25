import { beforeEach, describe, expect, it } from "vitest";
import { loadAllDebts } from "@/expenses/debts";
import { describeBalance, describePayment, describeShare, loadExpense, loadExpenses, loadNewExpense, loadPayments, paymentStatus } from "@/expenses/load";
import { allPages, isRefusal, somePages } from "@/expenses/pages";
import { createApiClient, type Schemas } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

type Answer = object | [status: number, reason: string];
let answers: Record<string, Answer | ((query: URLSearchParams) => Answer)>;
const api = createApiClient({
  baseUrl: "https://api.test",
  fetch: async (request) => {
    const url = new URL(request.url);
    const found = answers[url.pathname] ?? [404, "NOT_FOUND"];
    const answer = typeof found === "function" ? found(url.searchParams) : found;
    return Array.isArray(answer) ? Response.json({ error: { reason: answer[1], message: "No" } }, { status: answer[0] }) : Response.json(answer);
  },
});
const expense = {
  expenseId: "e", groupId: "g", description: "Dinner", payerAccountId: "a", currencyCode: "INR", amountMinor: "9000", splitMethod: "SPLIT_METHOD_EQUAL",
  shares: [{ accountId: "a", amountMinor: "4500" }, { accountId: "r", amountMinor: "4500" }], status: "EXPENSE_STATUS_ACTIVE", creatorAccountId: "a", version: "1",
};
const names: Record<string, string> = { a: "Asha", r: "Ravi" };

beforeEach(() => {
  answers = {
    "/v1/me": { account: { accountId: "a", displayName: "Asha", contacts: [] } },
    "/v1/me/obligations": { obligations: [{ groupId: "g", currencyCode: "INR", counterpartyAccountId: "r", netMinor: "4500", counterpartyDisplayName: "Ravi" }] },
    "/v1/profiles": (query) => ({ profiles: query.getAll("accountIds").flatMap((ids) => ids.split(",")).filter((id) => names[id]).map((accountId) => ({ accountId, displayName: names[accountId] })) }),
    "/v1/groups/g": { group: { groupId: "g", name: "Hikers", status: "GROUP_STATUS_ACTIVE" } },
    "/v1/groups/g/members": { members: [{ accountId: "a" }, { accountId: "r" }, { accountId: "xyz123" }], nextPageToken: "" },
    "/v1/groups/g/settlements": { settlements: [], nextPageToken: "" },
    "/v1/groups/g/expenses": (query) => (query.get("pageToken") ? { expenses: [{ ...expense, expenseId: "f" }], nextPageToken: "" } : { expenses: [expense], nextPageToken: "2" }),
    "/v1/groups/g/expenses/e": { expense },
    "/v1/groups/g/balances": { currencyCode: "INR", balances: [{ accountId: "a", netMinor: "4500" }, { accountId: "r", netMinor: "-4500" }] },
    "/v1/groups/g/debts": { debts: [{ debtorAccountId: "r", creditorAccountId: "a", amountMinor: "4500" }] },
  };
});

describe("the list of expenses", () => {
  it("shows as many pages as were asked for", async () => {
    expect((await loadExpenses(api, "g", 1)).book).toMatchObject({ hasMore: true, expenses: [{ expenseId: "e" }], names: { a: "Asha", r: "Ravi" } });
    expect((await loadExpenses(api, "g", 2)).book).toMatchObject({ hasMore: false, expenses: [{ expenseId: "e" }, { expenseId: "f" }] });
  });

  it.each(["FEATURE_DISABLED", "GROUP_NOT_ACTIVE"])("still has one's own debts with %s", async (reason) => {
    answers["/v1/groups/g/expenses"] = [409, reason];
    expect(await loadExpenses(api, "g", 1)).toMatchObject({ book: reason, debts: [{ name: "Ravi", netMinor: 4500n }] });
  });

  it("does not hide other failures", async () => {
    answers["/v1/groups/g/expenses"] = [403, "NOT_A_MEMBER"];
    await expect(loadExpenses(api, "g", 1)).rejects.toMatchObject({ reason: "NOT_A_MEMBER" });
  });
});

describe("what one may do with an expense", () => {
  it("the person who added it changes and voids it", async () => expect(await loadExpense(api, "g", "e")).toMatchObject({ canChange: true, canVoid: true }));

  it("others do not, and nobody once it is voided", async () => {
    answers["/v1/groups/g/expenses/e"] = { expense: { ...expense, creatorAccountId: "r" } };
    expect(await loadExpense(api, "g", "e")).toMatchObject({ canChange: false, canVoid: false });
    answers["/v1/groups/g/expenses/e"] = { expense: { ...expense, status: "EXPENSE_STATUS_VOIDED" } };
    expect(await loadExpense(api, "g", "e")).toMatchObject({ canChange: false, canVoid: false });
  });

  it("it can only be voided once somebody in it has left", async () => {
    answers["/v1/groups/g/members"] = { members: [{ accountId: "a" }], nextPageToken: "" };
    expect(await loadExpense(api, "g", "e")).toMatchObject({ canChange: false, canVoid: true, hasFormerMember: true });
  });
});

it("a new expense names all members so that they can be told apart", async () => {
  expect(await loadNewExpense(api, "g")).toEqual({
    me: "a", currency: "INR", people: [{ accountId: "a", name: "Asha (you)" }, { accountId: "r", name: "Ravi" }, { accountId: "xyz123", name: "Unknown member xyz1" }],
  });
  answers["/v1/groups/g"] = { group: { groupId: "g", status: "GROUP_STATUS_RESTRICTED" } };
  expect((await loadNewExpense(api, "g")).people).toEqual([]);
});

describe("debts of all groups", () => {
  it.each<[Answer, string]>([
    [{ group: { groupId: "g", name: "Hikers" } }, "Hikers"], [[403, "NOT_A_MEMBER"], "A group you are no longer in"], [[404, "NOT_FOUND"], "A group you are no longer in"],
    [[503, "UNAVAILABLE"], "A group whose name is unavailable now"],
  ])("are there whatever Group says: %j", async (group, title) => {
    answers["/v1/groups/g"] = group;
    expect(await loadAllDebts(api)).toMatchObject([{ groupId: "g", title, debts: [{ netMinor: 4500n }] }]);
  });

  it("ask to sign in again when the session has ended", async () => {
    answers["/v1/groups/g"] = [401, "UNAUTHENTICATED"];
    await expect(loadAllDebts(api)).rejects.toMatchObject({ status: 401 });
  });
});

it("names both sides of a payment", async () => {
  const settlement = (part: object) => ({
    settlementId: "s", groupId: "g", payerAccountId: "a", payeeAccountId: "r", currencyCode: "INR", amountMinor: "4500", status: "SETTLEMENT_STATUS_CONFIRMED",
    proposerAccountId: "a", counterpartyDisplayName: "", ...part,
  });
  answers["/v1/groups/g/settlements"] = { nextPageToken: "", settlements: [settlement({}), settlement({ payerAccountId: "gone", payeeAccountId: "a", counterpartyDisplayName: "Meera" }), settlement({ payerAccountId: "gone" })] };
  const { me, settlements, names: found } = await loadPayments(api, "g", 1);
  expect(settlements.map((s) => describePayment(s, me, found))).toEqual(["You paid Ravi INR 45.00", "Meera paid you INR 45.00", "Unknown member paid Ravi INR 45.00"]);
});

it("describes balances, shares and states", () => {
  expect([["a", "4500"], ["a", "-1"], ["r", "4500"], ["r", "-1"], ["r", "0"]].map(([accountId, netMinor]) => describeBalance({ accountId: accountId!, netMinor: netMinor! }, "a", "INR")))
    .toEqual(["Get back INR 45.00", "Owe INR 0.01", "Gets back INR 45.00", "Owes INR 0.01", "Even"]);
  expect(describeShare({ amountMinor: "667", basisPoints: 6667 }, { ...expense, currencyCode: "KWD", splitMethod: "SPLIT_METHOD_PERCENTAGE" } as Schemas["Expense"])).toBe("KWD 0.667 (66.67%)");
  expect(paymentStatus("SETTLEMENT_STATUS_CANCELLED")).toBe("Withdrawn");
  expect(paymentStatus("SETTLEMENT_STATUS_NEW" as Schemas["SettlementStatus"])).toBe("Unknown status");
});

it("reads pages until the last one, but not for ever", async () => {
  expect(await allPages(async (token) => ({ items: [Number(token ?? 1)], next: token === "3" ? "" : String(Number(token ?? 1) + 1) }))).toEqual([1, 2, 3]);
  expect((await somePages(2, async () => ({ items: [0], next: "again" }))).next).toBe("again");
  expect(await allPages(async () => ({ items: [0], next: "again" }))).toHaveLength(20);
});

it("tells a clear no from an unclear outcome", () => {
  expect([[409, true], [403, true], [401, false], [0, false], [504, false]].map(([status]) => isRefusal(new ApiError(status as number, "X", "")))).toEqual([true, true, false, false, false]);
  expect(isRefusal(new Error("bug"))).toBe(false);
});
