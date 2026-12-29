import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import { invalid, Refusal } from "./refusal.ts";

type Schemas = components["schemas"];
interface Entry { debtor: string; creditor: string; amount: bigint }
type ExpenseInput = Schemas["CreateExpenseBody"] & Schemas["UpdateExpenseBody"];

/** One group's expenses, as services/expense-svc keeps them: who owes whom directly. Balances are sums. */
export class FakeLedger {
  currency = "";
  readonly expenses: Schemas["Expense"][] = [];
  readonly settlements: Schemas["Settlement"][] = [];
  readonly #entries: Entry[] = [];
  readonly #groupId: string;

  constructor(groupId: string) {
    this.#groupId = groupId;
  }

  create(account: string, members: Set<string>, body: ExpenseInput): Schemas["Expense"] {
    if (!/^[A-Z]{3}$/.test(body.currencyCode ?? "")) throw invalid("currency_code must be an ISO 4217 code");
    const fields = this.#read(body, members);
    if (this.currency && this.currency !== body.currencyCode) throw new Refusal(422, "CURRENCY_MISMATCH", `This group keeps its expenses in ${this.currency}`);
    this.currency = body.currencyCode!;
    const expense: Schemas["Expense"] = {
      expenseId: randomUUID(), groupId: this.#groupId, currencyCode: this.currency, status: "EXPENSE_STATUS_ACTIVE",
      creatorAccountId: account, createTime: new Date().toISOString(), version: "1", ...fields,
    };
    this.expenses.unshift(expense);
    this.#book(expense, false);
    return expense;
  }

  find(expenseId: string): Schemas["Expense"] {
    const expense = this.expenses.find((e) => e.expenseId === expenseId);
    if (!expense) throw new Refusal(404, "NOT_FOUND", "No such expense");
    return expense;
  }

  #own(expenseId: string, account: string): Schemas["Expense"] {
    const expense = this.find(expenseId);
    if (expense.creatorAccountId !== account) throw new Refusal(403, "PERMISSION_DENIED", "Only the person who added the expense may change it");
    return expense;
  }

  update(expenseId: string, account: string, members: Set<string>, body: ExpenseInput): Schemas["Expense"] {
    const expense = this.#own(expenseId, account);
    if (expense.status !== "EXPENSE_STATUS_ACTIVE") throw new Refusal(422, "FAILED_PRECONDITION", "The expense has been voided");
    if (expense.version !== body.expectedVersion) throw new Refusal(409, "STALE_VERSION");
    if (![expense.payerAccountId, ...expense.shares.map((s) => s.accountId!)].every((id) => members.has(id))) throw new Refusal(422, "FAILED_PRECONDITION", "Somebody in this expense has left the group. Void it and add a new one");
    const fields = this.#read(body, members);
    this.#book(expense, true);
    Object.assign(expense, fields, { version: String(Number(expense.version) + 1) });
    this.#book(expense, false);
    return expense;
  }

  void(expenseId: string, account: string): Schemas["Expense"] {
    const expense = this.#own(expenseId, account);
    if (expense.status !== "EXPENSE_STATUS_VOIDED") {
      this.#book(expense, true);
      Object.assign(expense, { status: "EXPENSE_STATUS_VOIDED", version: String(Number(expense.version) + 1) });
    }
    return expense;
  }

  /** What `debtor` owes `creditor` directly. Negative if it is the other way round. */
  debt(debtor: string, creditor: string): bigint {
    return this.#entries.reduce((total, e) => total + (e.debtor === debtor && e.creditor === creditor ? e.amount : e.debtor === creditor && e.creditor === debtor ? -e.amount : 0n), 0n);
  }

  counterparties(account: string): string[] {
    const others = this.#entries.flatMap((e) => (e.debtor === account ? [e.creditor] : e.creditor === account ? [e.debtor] : []));
    return [...new Set(others)].sort();
  }

  balances(members: Iterable<string>): Schemas["Balance"][] {
    const net = new Map<string, bigint>([...members].map((id) => [id, 0n]));
    for (const { debtor, creditor, amount } of this.#entries) {
      net.set(creditor, (net.get(creditor) ?? 0n) + amount);
      net.set(debtor, (net.get(debtor) ?? 0n) - amount);
    }
    const current = new Set(members);
    return [...net].filter(([id, value]) => value !== 0n || current.has(id)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([accountId, value]) => ({ accountId, netMinor: String(value) }));
  }

  simplified(): Schemas["Debt"][] {
    const open = this.balances([]).map((b) => ({ id: b.accountId, net: BigInt(b.netMinor) }));
    const debts: Schemas["Debt"][] = [];
    for (;;) {
      open.sort((a, b) => (a.net < b.net ? -1 : a.net > b.net ? 1 : a.id < b.id ? -1 : 1));
      const [debtor, creditor] = [open[0], open.at(-1)];
      if (!debtor || !creditor || debtor.net === 0n) return debts;
      const amount = -debtor.net < creditor.net ? -debtor.net : creditor.net;
      debts.push({ debtorAccountId: debtor.id, creditorAccountId: creditor.id, amountMinor: String(amount) });
      debtor.net += amount;
      creditor.net -= amount;
    }
  }

  propose(account: string, body: Schemas["ProposeSettlementBody"]): Schemas["Settlement"] {
    const { payerAccountId: payer = "", payeeAccountId: payee = "" } = body;
    const amount = BigInt(body.amountMinor ?? 0);
    if (!payer || !payee || payer === payee) throw invalid("The payer and the payee must be two people");
    if (amount <= 0n) throw invalid("amount_minor must be positive");
    if (![payer, payee].includes(account)) throw new Refusal(403, "PERMISSION_DENIED", "You can settle only your own debts");
    const waiting = this.settlements.reduce((total, s) => total + (s.status === "SETTLEMENT_STATUS_PROPOSED" && s.payerAccountId === payer && s.payeeAccountId === payee ? BigInt(s.amountMinor) : 0n), 0n);
    if (amount > this.debt(payer, payee) - waiting) throw new Refusal(422, "FAILED_PRECONDITION", "The payer does not owe the payee this much, or it is already in an open proposal");
    const settlement: Schemas["Settlement"] = {
      settlementId: randomUUID(), groupId: this.#groupId, payerAccountId: payer, payeeAccountId: payee, currencyCode: this.currency, amountMinor: String(amount),
      status: "SETTLEMENT_STATUS_PROPOSED", proposerAccountId: account, createTime: new Date().toISOString(), counterpartyDisplayName: "",
    };
    this.settlements.unshift(settlement);
    return settlement;
  }

  decide(settlementId: string, account: string, status: "CONFIRMED" | "REJECTED" | "CANCELLED"): Schemas["Settlement"] {
    const settlement = this.settlements.find((s) => s.settlementId === settlementId && [s.payerAccountId, s.payeeAccountId].includes(account));
    if (!settlement) throw new Refusal(404, "NOT_FOUND", "No such settlement");
    const mine = settlement.proposerAccountId === account;
    if (status === "CANCELLED" && !mine) throw new Refusal(403, "PERMISSION_DENIED");
    if (status !== "CANCELLED" && mine) throw new Refusal(403, "SELF_CONFIRMATION");
    if (settlement.status === `SETTLEMENT_STATUS_${status}`) return settlement;
    if (settlement.status !== "SETTLEMENT_STATUS_PROPOSED") throw new Refusal(422, "SETTLEMENT_NOT_PENDING");
    const { payerAccountId: payer, payeeAccountId: payee } = settlement;
    if (status === "CONFIRMED") {
      if (BigInt(settlement.amountMinor) > this.debt(payer, payee)) throw new Refusal(422, "FAILED_PRECONDITION", "The debt is now smaller than this settlement. Propose a new one");
      this.#entries.push({ debtor: payee, creditor: payer, amount: BigInt(settlement.amountMinor) });
    }
    return Object.assign(settlement, { status: `SETTLEMENT_STATUS_${status}`, decideTime: new Date().toISOString() });
  }

  #book({ shares, payerAccountId }: Schemas["Expense"], reversal: boolean): void {
    for (const { accountId, amountMinor } of shares) {
      const amount = BigInt(amountMinor!);
      if (!amount || accountId === payerAccountId) continue;
      this.#entries.push(reversal ? { debtor: payerAccountId, creditor: accountId!, amount } : { debtor: accountId!, creditor: payerAccountId, amount });
    }
  }

  #read(body: ExpenseInput, members: Set<string>) {
    const description = body.description?.trim() ?? "";
    if (!description || description.length > 200) throw invalid("description must be 1 to 200 printable characters");
    const amount = BigInt(body.amountMinor ?? 0);
    if (amount < 1n || amount > 1_000_000_000_000n) throw invalid("amount_minor must be 1 to 1000000000000");
    const given = body.shares ?? [];
    const ids = given.map((s) => s.accountId!);
    if (!ids.length || new Set(ids).size !== ids.length) throw invalid("shares must name each person once");
    if (![body.payerAccountId!, ...ids].every((id) => members.has(id))) throw invalid("Everybody in an expense must be a member of the group");
    return {
      description, payerAccountId: body.payerAccountId!, amountMinor: String(amount), splitMethod: body.splitMethod!,
      expenseTime: body.expenseTime ?? new Date().toISOString(), shares: split(amount, body.splitMethod!, given),
    };
  }
}

/** The rounding of expense_svc/money.py: what is left goes, one unit each, by lost fraction, then by account ID. */
function split(total: bigint, method: Schemas["SplitMethod"], given: Schemas["Share"][]): Schemas["Share"][] {
  const shares = [...given].sort((a, b) => (a.accountId! < b.accountId! ? -1 : 1));
  if (method === "SPLIT_METHOD_EXACT") {
    if (shares.reduce((all, s) => all + BigInt(s.amountMinor ?? 0), 0n) !== total) throw new Refusal(400, "SPLIT_MISMATCH");
    return shares.map((s) => ({ accountId: s.accountId, amountMinor: s.amountMinor ?? "0", basisPoints: 0 }));
  }
  const isEqual = method === "SPLIT_METHOD_EQUAL";
  if (!isEqual && method !== "SPLIT_METHOD_PERCENTAGE") throw invalid("split_method is required");
  const weights = shares.map((s) => (isEqual ? 1n : BigInt(s.basisPoints ?? 0)));
  const whole = isEqual ? BigInt(shares.length) : 10_000n;
  if (weights.reduce((a, b) => a + b, 0n) !== whole) throw new Refusal(400, "SPLIT_MISMATCH");
  const parts = weights.map((w, index) => ({ index, amount: (total * w) / whole, lost: (total * w) % whole }));
  const left = Number(total - parts.reduce((all, p) => all + p.amount, 0n));
  for (const p of [...parts].sort((a, b) => (a.lost > b.lost ? -1 : a.lost < b.lost ? 1 : a.index - b.index)).slice(0, left)) p.amount += 1n;
  return shares.map((s, i) => ({ accountId: s.accountId, amountMinor: String(parts[i]!.amount), basisPoints: s.basisPoints ?? 0 }));
}
