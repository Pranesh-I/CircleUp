import { describe, expect, it } from "vitest";
import { CURRENCY_NAMES } from "@/expenses/currency-names";
import { describeRest, type Draft, previewShares, readDraft, startDraft } from "@/expenses/draft";
import type { Schemas } from "@/lib/api/client";
import { CURRENCIES } from "@/lib/money";

const people = [{ accountId: "a", name: "Asha (you)" }, { accountId: "r", name: "Ravi" }, { accountId: "m", name: "Meera" }];
const draft = (part: Partial<Draft>, currency = "INR"): Draft => ({ ...startDraft("a", people, currency), description: "Dinner", amount: "100", ...part });
const problemsOf = (given: Draft) => (readDraft(given, people) as { problems?: object }).problems;
const bodyOf = (given: Draft, expense?: Schemas["Expense"]) => (readDraft(given, people, expense) as { body?: object }).body;

const expense = (part: Partial<Schemas["Expense"]>): Schemas["Expense"] => ({
  expenseId: "e", groupId: "g", description: "Hotel", payerAccountId: "r", currencyCode: "INR", amountMinor: "9000", splitMethod: "SPLIT_METHOD_EQUAL",
  shares: [{ accountId: "a", amountMinor: "4500" }, { accountId: "r", amountMinor: "4500" }], status: "EXPENSE_STATUS_ACTIVE", creatorAccountId: "a",
  expenseTime: "2026-12-20T18:45:10Z", version: "3", ...part,
});

describe("a new expense", () => {
  it("is divided equally between everybody, and paid by me today", () => expect(bodyOf(draft({ description: "  Dinner " }))).toEqual({
    description: "Dinner", payerAccountId: "a", amountMinor: "10000", splitMethod: "SPLIT_METHOD_EQUAL", shares: [{ accountId: "a" }, { accountId: "r" }, { accountId: "m" }],
  }));

  it("sends exact amounts in the currency's own units", () => {
    const given = draft({ method: "SPLIT_METHOD_EXACT", amount: "10.005", amounts: { a: "4.005", m: " 6 ", r: "" } }, "KWD");
    expect(describeRest(given, people)).toBe("Everything is divided.");
    expect(bodyOf(given)).toMatchObject({ amountMinor: "10005", shares: [{ accountId: "a", amountMinor: "4005" }, { accountId: "m", amountMinor: "6000" }] });
  });

  it("stays exact where floating point does not", () => {
    const given = draft({ method: "SPLIT_METHOD_EXACT", amount: "0.3", amounts: { a: "0.1", r: "0.2" } });
    expect(bodyOf(given)).toMatchObject({ amountMinor: "30", shares: [{ amountMinor: "10" }, { amountMinor: "20" }] });
    expect(problemsOf(draft({ method: "SPLIT_METHOD_EXACT", amount: "9999999999.99", amounts: { a: "9999999999.98" } }))).toEqual({ shares: "INR 0.01 is not divided yet." });
  });

  it("sends percentages as basis points", () => {
    const given = draft({ method: "SPLIT_METHOD_PERCENTAGE", percentages: { a: "33.33", r: "66.68" } });
    expect(describeRest(given, people)).toBe("0.01% too much.");
    expect(problemsOf(given)).toEqual({ shares: "The shares are 0.01% too high." });
    expect(bodyOf({ ...given, percentages: { a: "33.33", r: "66.67" } })).toMatchObject({ shares: [{ accountId: "a", basisPoints: 3333 }, { accountId: "r", basisPoints: 6667 }] });
  });

  it("sends a chosen day as noon", () => expect(bodyOf(draft({ day: "2026-12-20" }))).toMatchObject({ expenseTime: "2026-12-20T12:00:00Z" }));

  it.each<[string, Partial<Draft>, object]>([
    ["nothing", { description: " ", amount: "" }, { description: "Enter what the money was for.", amount: "Enter an amount such as 125.00, without commas." }],
    ["a comma", { amount: "1,00" }, { amount: "Enter an amount such as 125.00, without commas." }],
    ["zero", { amount: "0.00" }, { amount: "Enter an amount such as 125.00, without commas." }],
    ["too much", { amount: "10000000000.01" }, { amount: "At most INR 10,000,000,000.00." }],
    ["nobody", { included: [] }, { shares: "Choose at least one person." }],
    ["no shares", { method: "SPLIT_METHOD_EXACT" }, { shares: "Enter the share of at least one person." }],
    ["an unreadable amount", { method: "SPLIT_METHOD_EXACT", amounts: { a: "1,5" } }, { shares: "Enter each share as an amount, without commas." }],
    ["an unreadable percentage", { method: "SPLIT_METHOD_PERCENTAGE", percentages: { a: "33.333" } }, { shares: "Enter each share as a percentage with at most 2 decimals." }],
  ])("refuses %s", (_, part, problems) => expect(problemsOf(draft(part))).toEqual(problems));

  it("says nothing about the rest while it cannot be known", () => {
    expect(describeRest(draft({}), people)).toBeUndefined();
    expect(describeRest(draft({ method: "SPLIT_METHOD_EXACT", amount: "x", amounts: { a: "1" } }), people)).toBeUndefined();
    expect(describeRest(draft({ method: "SPLIT_METHOD_EXACT", amounts: { a: "40" } }), people)).toBe("INR 60.00 left to divide.");
  });
});

describe("the share of each person, while somebody types", () => {
  it.each<[string, Partial<Draft>, Record<string, string>]>([
    ["equally, with what is left over", {}, { a: "INR 33.34", m: "INR 33.33", r: "INR 33.33" }],
    ["equally, without one person", { included: ["a", "m"] }, { a: "INR 50.00", m: "INR 50.00" }],
    ["by percentage", { method: "SPLIT_METHOD_PERCENTAGE", percentages: { a: "33.33", r: "66.67" } }, { a: "INR 33.33", r: "INR 66.67" }],
    ["by percentage, not complete", { method: "SPLIT_METHOD_PERCENTAGE", percentages: { a: "33.33" } }, {}],
    ["by percentage, unreadable", { method: "SPLIT_METHOD_PERCENTAGE", percentages: { a: "x" } }, {}],
    ["by amount, which is what was typed", { method: "SPLIT_METHOD_EXACT", amounts: { a: "100" } }, {}],
    ["no amount yet", { amount: "" }, {}], ["an unreadable amount", { amount: "1,0" }, {}], ["nobody", { included: [] }, {}],
  ])("is shown %s", (_, part, expected) => expect(previewShares(draft(part), people)).toEqual(expected));

  it("follows the currency", () => expect(previewShares(draft({ amount: "100" }, "JPY"), people)).toEqual({ a: "JPY 34", m: "JPY 33", r: "JPY 33" }));
});

describe("changing an expense", () => {
  it.each<Schemas["Expense"]>([
    expense({}),
    expense({ splitMethod: "SPLIT_METHOD_EXACT", shares: [{ accountId: "a", amountMinor: "1" }, { accountId: "m", amountMinor: "8999" }] }),
    expense({ splitMethod: "SPLIT_METHOD_PERCENTAGE", shares: [{ accountId: "a", amountMinor: "2999", basisPoints: 3333 }, { accountId: "r", amountMinor: "6001", basisPoints: 6667 }] }),
    expense({ currencyCode: "JPY", splitMethod: "SPLIT_METHOD_EXACT", shares: [{ accountId: "r", amountMinor: "9000" }] }),
  ])("sends back what was there if nothing was touched", (one) => {
    const field = one.splitMethod === "SPLIT_METHOD_EXACT" ? "amountMinor" : "basisPoints";
    expect(bodyOf(startDraft("a", people, one.currencyCode, one), one)).toEqual({
      description: "Hotel", payerAccountId: "r", amountMinor: "9000", splitMethod: one.splitMethod, expenseTime: "2026-12-20T18:45:10Z",
      shares: one.shares.map((s) => ({ accountId: s.accountId, ...(one.splitMethod !== "SPLIT_METHOD_EQUAL" && { [field]: s[field] }) })),
    });
  });

  it("gives another day a new time", () => {
    const one = expense({});
    expect(bodyOf({ ...startDraft("a", people, "INR", one), day: "2026-12-21" }, one)).toMatchObject({ expenseTime: "2026-12-21T12:00:00Z" });
  });
});

it("names every currency", () => expect(Object.keys(CURRENCY_NAMES)).toEqual(CURRENCIES));
