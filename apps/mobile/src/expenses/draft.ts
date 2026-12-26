import type { Schemas } from "@/lib/api/client";
import { absolute, currencyDigits, formatMoney, MAXIMUM_AMOUNT, parseDecimal, splitByPercentage, splitEqually, sum, toDecimal, WHOLE } from "@/lib/money";

export const METHODS = [["SPLIT_METHOD_EQUAL", "Equally"], ["SPLIT_METHOD_EXACT", "By amount"], ["SPLIT_METHOD_PERCENTAGE", "By percentage"]] as const;
export type Method = (typeof METHODS)[number][0];
const PERCENT_DIGITS = 2; // Basis points.

export interface Person { accountId: string; name: string }
/** What is in the form, as it was typed. Shares are by account ID. */
export interface Draft {
  description: string; currency: string; amount: string; payer: string;
  /** `2026-12-26`, or "" for today. */
  day: string;
  method: Method; included: string[]; amounts: Record<string, string>; percentages: Record<string, string>;
}
type Body = Omit<Required<Schemas["CreateExpenseBody"]>, "expenseTime" | "currencyCode"> & { expenseTime?: string };
export interface Problems { description?: string; amount?: string; shares?: string }

/** Empty, or filled with the expense to change. */
export function startDraft(me: string, people: Person[], currency: string, expense?: Schemas["Expense"]): Draft {
  const digits = currencyDigits(currency);
  const everybody = people.map((p) => p.accountId);
  if (!expense) return { description: "", currency, amount: "", payer: me, day: "", method: "SPLIT_METHOD_EQUAL", included: everybody, amounts: {}, percentages: {} };
  const shares = (read: (share: Schemas["Share"]) => string) => Object.fromEntries(expense.shares.map((s) => [s.accountId!, read(s)]));
  return {
    description: expense.description, currency, amount: toDecimal(BigInt(expense.amountMinor), digits), payer: expense.payerAccountId,
    day: expense.expenseTime?.slice(0, 10) ?? "", method: expense.splitMethod as Method,
    included: everybody.filter((id) => expense.shares.some((s) => s.accountId === id)),
    amounts: expense.splitMethod === "SPLIT_METHOD_EXACT" ? shares((s) => toDecimal(BigInt(s.amountMinor ?? 0), digits)) : {},
    percentages: expense.splitMethod === "SPLIT_METHOD_PERCENTAGE" ? shares((s) => toDecimal(BigInt(s.basisPoints ?? 0), PERCENT_DIGITS)) : {},
  };
}

function readShares(draft: Draft, people: Person[]) {
  const isExact = draft.method === "SPLIT_METHOD_EXACT";
  const digits = isExact ? currencyDigits(draft.currency) : PERCENT_DIGITS;
  const texts = isExact ? draft.amounts : draft.percentages;
  const typed = people.map(({ accountId }) => ({ accountId, text: (texts[accountId] ?? "").trim() })).filter((p) => p.text)
    .map((p) => ({ accountId: p.accountId, units: parseDecimal(p.text, digits) }));
  const isReadable = typed.every((p) => p.units !== undefined);
  const whole = isExact ? parseDecimal(draft.amount, digits) : WHOLE;
  return {
    isExact, typed, isReadable, rest: whole === undefined || !isReadable ? undefined : whole - sum(typed.map((p) => p.units!)),
    show: (units: bigint) => (isExact ? formatMoney(units, draft.currency) : `${toDecimal(units, PERCENT_DIGITS)}%`),
  };
}

/** What is left to divide, while somebody types. Undefined where there is nothing to say. */
export function describeRest(draft: Draft, people: Person[]): string | undefined {
  if (draft.method === "SPLIT_METHOD_EQUAL") return undefined;
  const { rest, show } = readShares(draft, people);
  if (rest === undefined) return undefined;
  return rest === 0n ? "Everything is divided." : rest > 0n ? `${show(rest)} left to divide.` : `${show(-rest)} too much.`;
}

/** What each person will owe, as text, exactly as Expense will divide it. Empty until that is certain, and for amounts that somebody types. */
export function previewShares(draft: Draft, people: Person[]): Record<string, string> {
  const amount = parseDecimal(draft.amount, currencyDigits(draft.currency));
  if (!amount || amount > MAXIMUM_AMOUNT || draft.method === "SPLIT_METHOD_EXACT") return {};
  let shares: Map<string, bigint>;
  if (draft.method === "SPLIT_METHOD_EQUAL") {
    const included = people.map((p) => p.accountId).filter((id) => draft.included.includes(id));
    if (!included.length) return {};
    shares = splitEqually(amount, included);
  } else {
    const { typed, rest } = readShares(draft, people);
    if (rest !== 0n) return {};
    shares = splitByPercentage(amount, new Map(typed.map((p) => [p.accountId, p.units!])));
  }
  return Object.fromEntries([...shares].map(([id, units]) => [id, formatMoney(units, draft.currency)]));
}

function sharesProblem(draft: Draft, people: Person[]): string | undefined {
  if (draft.method === "SPLIT_METHOD_EQUAL") return people.some((p) => draft.included.includes(p.accountId)) ? undefined : "Choose at least one person.";
  const { isExact, typed, isReadable, rest, show } = readShares(draft, people);
  if (!typed.length) return "Enter the share of at least one person.";
  if (!isReadable) return isExact ? "Enter each share as an amount, without commas." : "Enter each share as a percentage with at most 2 decimals.";
  if (rest) return rest > 0n ? `${show(rest)} is not divided yet.` : `The shares are ${show(absolute(rest))} too high.`;
  return undefined;
}

/** What to send, or what is wrong. The server divides, and checks everything again. */
export function readDraft(draft: Draft, people: Person[], expense?: Schemas["Expense"]): { problems: Problems } | { body: Body } {
  const digits = currencyDigits(draft.currency);
  const description = draft.description.trim();
  const amount = parseDecimal(draft.amount, digits);
  const problems: Problems = {};
  if (!description) problems.description = "Enter what the money was for.";
  if (!amount) problems.amount = `Enter an amount such as ${toDecimal(125n * 10n ** BigInt(digits), digits)}, without commas.`;
  else if (amount > MAXIMUM_AMOUNT) problems.amount = `At most ${formatMoney(MAXIMUM_AMOUNT, draft.currency)}.`;
  const shares = sharesProblem(draft, people);
  if (shares) problems.shares = shares;
  if (Object.keys(problems).length) return { problems };

  const { isExact, typed } = readShares(draft, people);
  return {
    body: {
      description, payerAccountId: draft.payer, amountMinor: String(amount), splitMethod: draft.method,
      shares: draft.method === "SPLIT_METHOD_EQUAL" ? people.filter((p) => draft.included.includes(p.accountId)).map(({ accountId }) => ({ accountId }))
        : typed.map(({ accountId, units }) => (isExact ? { accountId, amountMinor: String(units) } : { accountId, basisPoints: Number(units) })),
      // An unchanged day keeps its exact time. Noon is on the same day in nearly every time zone.
      ...(draft.day && { expenseTime: expense?.expenseTime?.startsWith(draft.day) ? expense.expenseTime : `${draft.day}T12:00:00Z` }),
    },
  };
}
