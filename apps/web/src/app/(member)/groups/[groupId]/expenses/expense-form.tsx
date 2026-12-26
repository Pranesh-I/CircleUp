"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useIsReady } from "@/components/button";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Card, Field, SelectField } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { absolute, currencyDigits, formatMoney, MAXIMUM_AMOUNT, parseDecimal, splitByPercentage, splitEqually, sum, toDecimal, WHOLE } from "@/lib/money";

type Method = "SPLIT_METHOD_EQUAL" | "SPLIT_METHOD_EXACT" | "SPLIT_METHOD_PERCENTAGE";
const METHODS: [Method, string][] = [["SPLIT_METHOD_EQUAL", "Equally"], ["SPLIT_METHOD_EXACT", "By amount"], ["SPLIT_METHOD_PERCENTAGE", "By percentage"]];
const PERCENT_DIGITS = 2; // Basis points.

export interface Person { accountId: string; name: string }
type Body = Omit<Required<Schemas["CreateExpenseBody"]>, "expenseTime" | "currencyCode"> & { expenseTime?: string };

export function ExpenseForm({ groupId, me, people, currency: fixedCurrency, currencies, expense }: {
  groupId: string; me: string; people: Person[];
  /** The first expense decides the group's currency. */
  currency?: string;
  currencies: { code: string; name: string }[];
  /** To change this one. */
  expense?: Schemas["Expense"];
}) {
  const router = useRouter();
  const isReady = useIsReady();
  const [chosenCurrency, setCurrency] = useState("INR");
  const currency = fixedCurrency ?? chosenCurrency;
  const digits = currencyDigits(currency);
  const [method, setMethod] = useState<Method>((expense?.splitMethod as Method | undefined) ?? "SPLIT_METHOD_EQUAL");
  const [amountText, setAmount] = useState(expense ? toDecimal(BigInt(expense.amountMinor), digits) : "");
  const shareOf = (id: string) => expense?.shares.find((s) => s.accountId === id);
  const [included, setIncluded] = useState(() => new Set(people.filter((p) => !expense || shareOf(p.accountId)).map((p) => p.accountId)));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => (expense?.splitMethod === "SPLIT_METHOD_EXACT"
    ? Object.fromEntries(expense.shares.map((s) => [s.accountId!, toDecimal(BigInt(s.amountMinor ?? 0), digits)])) : {}));
  const [percentages, setPercentages] = useState<Record<string, string>>(() => (expense?.splitMethod === "SPLIT_METHOD_PERCENTAGE"
    ? Object.fromEntries(expense.shares.map((s) => [s.accountId!, toDecimal(BigInt(s.basisPoints ?? 0), PERCENT_DIGITS)])) : {}));
  const [errors, setErrors] = useState<{ description?: string; amount?: string; shares?: string }>({});
  const [saved, setSaved] = useState(false);

  const create = useAction((api, body: Body & { currencyCode: string }, key) => unwrap(
    api.POST("/v1/groups/{groupId}/expenses", { params: { path: { groupId }, header: withKey(key) }, body }),
  ));
  const update = useAction((api, body: Body & { expectedVersion: string }, key) => unwrap(
    api.PUT("/v1/groups/{groupId}/expenses/{expenseId}", { params: { path: { groupId, expenseId: expense!.expenseId }, header: withKey(key) }, body }),
  ));
  const pending = create.pending || update.pending || saved;

  const amount = parseDecimal(amountText, digits);
  const isExact = method === "SPLIT_METHOD_EXACT";
  const texts = isExact ? amounts : percentages;
  const typed = people.map((p) => ({ accountId: p.accountId, text: (texts[p.accountId] ?? "").trim() })).filter((p) => p.text)
    .map((p) => ({ accountId: p.accountId, units: parseDecimal(p.text, isExact ? digits : PERCENT_DIGITS) }));
  const unreadable = typed.some((p) => p.units === undefined);
  const whole = isExact ? amount : WHOLE;
  const rest = whole === undefined || unreadable ? undefined : whole - sum(typed.map((p) => p.units!));

  /** What each person will owe, exactly as Expense will divide it. Empty until that is certain. */
  function preview(): Map<string, bigint> {
    if (!amount || isExact) return new Map();
    if (method === "SPLIT_METHOD_EQUAL") return included.size ? splitEqually(amount, [...included]) : new Map();
    return rest === 0n ? splitByPercentage(amount, new Map(typed.map((p) => [p.accountId, p.units!]))) : new Map();
  }
  const shares = preview();
  const shareText = (id: string) => (shares.has(id) ? formatMoney(shares.get(id)!, currency) : "");

  function show(units: bigint): string {
    return isExact ? formatMoney(units, currency) : `${toDecimal(units, PERCENT_DIGITS)}%`;
  }

  function sharesProblem(): string | undefined {
    if (method === "SPLIT_METHOD_EQUAL") return included.size ? undefined : "Choose at least one person.";
    if (!typed.length) return "Enter the share of at least one person.";
    if (unreadable) return isExact ? "Enter each share as an amount, without commas." : "Enter each share as a percentage with at most 2 decimals.";
    if (rest) return rest > 0n ? `${show(rest)} is not divided yet.` : `The shares are ${show(absolute(rest))} too high.`;
    return undefined;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const description = String(form.get("description") ?? "").trim();
    const found = {
      description: description ? undefined : "Enter what the money was for.",
      amount: amount === undefined || amount === 0n ? `Enter an amount such as ${toDecimal(125n * 10n ** BigInt(digits), digits)}, without commas.`
        : amount > MAXIMUM_AMOUNT ? `At most ${formatMoney(MAXIMUM_AMOUNT, currency)}.` : undefined,
      shares: sharesProblem(),
    };
    setErrors(found);
    const first = found.description ? "description" : found.amount ? "amount" : undefined;
    if (first) (event.currentTarget.elements.namedItem(first) as HTMLInputElement).focus();
    else if (found.shares) document.getElementById("shares")?.focus();
    if (first || found.shares || amount === undefined) return;

    const date = String(form.get("date") ?? "");
    const body: Body = {
      description, payerAccountId: String(form.get("payer")), amountMinor: String(amount), splitMethod: method,
      shares: method === "SPLIT_METHOD_EQUAL" ? people.filter((p) => included.has(p.accountId)).map(({ accountId }) => ({ accountId }))
        : typed.map(({ accountId, units }) => (isExact ? { accountId, amountMinor: String(units) } : { accountId, basisPoints: Number(units) })),
      // An unchanged day keeps its exact time. Noon is on the same day in nearly every time zone.
      ...(date && { expenseTime: expense?.expenseTime?.startsWith(date) ? expense.expenseTime : `${date}T12:00:00Z` }),
    };
    const done = ({ expense: result }: { expense?: Schemas["Expense"] }) => {
      setSaved(true); // Stays disabled while the next page loads.
      router.push(`/groups/${groupId}/expenses${result ? `/${result.expenseId}` : ""}`);
    };
    if (expense) void update.run({ ...body, expectedVersion: expense.version }, done);
    else void create.run({ ...body, currencyCode: currency }, done);
  }

  return (
    // Nothing can be entered, or brought back by the browser, before this code runs. The page would show it, but another currency
    // or split would be saved.
    <form onSubmit={submit} noValidate autoComplete="off" className="form-cards">
      <fieldset disabled={!isReady} className="contents">
      <div className="form-notice"><ErrorNotice
        error={create.error ?? update.error}
        messages={{
          CURRENCY_MISMATCH: "Somebody has just added the first expense in another currency. Reload the page to continue with that one.",
          FAILED_PRECONDITION: "This expense can no longer be changed. It was voided, or somebody in it has left the group.",
        }}
      /></div>
      <Card title="The expense">
      <Field name="description" label="What was it for?" maxLength={200} autoComplete="off" defaultValue={expense?.description} error={errors.description} />
      {!fixedCurrency && (
        <SelectField name="currency" label="Currency" hint="This group will keep all its expenses in this currency. It cannot be changed later." value={currency} onChange={(event) => setCurrency(event.target.value)}>
          {currencies.map(({ code, name }) => <option key={code} value={code}>{code} – {name}</option>)}
        </SelectField>
      )}
      <Field name="amount" label={`Amount in ${currency}`} isLarge inputMode="decimal" autoComplete="off" value={amountText} onChange={(event) => setAmount(event.target.value)} error={errors.amount} />
      <SelectField name="payer" label="Who paid?" defaultValue={expense?.payerAccountId ?? me}>
        {people.map((p) => <option key={p.accountId} value={p.accountId}>{p.name}</option>)}
      </SelectField>
      <Field name="date" type="date" label="Date" hint="Leave it empty for today." min="1970-01-01" defaultValue={expense?.expenseTime?.slice(0, 10)} />

      </Card>
      <Card title="The split">
      <fieldset className="mb-4">
        <legend className="mb-1 font-medium">How is it divided?</legend>
        <div className="choices">
          {METHODS.map(([value, label]) => (
            <label key={value} className="choice">
              <input type="radio" name="method" value={value} checked={method === value} onChange={() => { setMethod(value); setErrors({}); }} />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset id="shares" tabIndex={-1} className="mb-4" aria-describedby={errors.shares ? "shares-hint shares-error" : "shares-hint"}>
        <legend className="mb-1 font-medium">{method === "SPLIT_METHOD_EQUAL" ? "Who takes part?" : isExact ? "Share of each person" : "Percentage of each person"}</legend>
        <p id="shares-hint" className="mb-2 text-sm text-muted">
          {method === "SPLIT_METHOD_EQUAL" ? "What cannot be divided evenly goes to some people, one smallest unit each." : "Leave a person empty who does not take part."}
        </p>
        {people.map(({ accountId, name }) => (method === "SPLIT_METHOD_EQUAL" ? (
          <div key={accountId} className="share-row">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
            <input
              type="checkbox" checked={included.has(accountId)} className="size-5 shrink-0 accent-accent"
              onChange={(event) => {
                const next = new Set(included);
                if (event.target.checked) next.add(accountId);
                else next.delete(accountId);
                setIncluded(next);
              }}
            />
            <span className="min-w-0 break-words">{name}</span>
          </label>
          <span className="shrink-0 font-medium">{shareText(accountId)}</span>
          </div>
        ) : (
          <div key={accountId} className="share-row">
            <div className="min-w-0 break-words">
              <label htmlFor={`share-${accountId}`}>{name}</label>
              {shares.has(accountId) && <p className="text-sm text-muted">{shareText(accountId)}</p>}
            </div>
            <span className="flex shrink-0 items-center gap-2">
              <input
                id={`share-${accountId}`} inputMode="decimal" autoComplete="off" value={texts[accountId] ?? ""}
                onChange={(event) => (isExact ? setAmounts : setPercentages)({ ...texts, [accountId]: event.target.value })}
                className="min-h-11 w-32 rounded-md border border-field bg-surface px-3 py-2 text-right"
              />
              <span className="w-10 text-muted">{isExact ? currency : "%"}</span>
            </span>
          </div>
        )))}
        {method !== "SPLIT_METHOD_EQUAL" && rest !== undefined && (
          <p role="status" className="mt-2 text-sm text-muted">{rest === 0n ? "Everything is divided." : rest > 0n ? `${show(rest)} left to divide.` : `${show(-rest)} too much.`}</p>
        )}
        {errors.shares && <p id="shares-error" role="alert" className="mt-1 text-sm text-danger">{errors.shares}</p>}
      </fieldset>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : expense ? "Save changes" : "Add expense"}</Button>
      </Card>
      </fieldset>
    </form>
  );
}
