import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { absolute, currencyDigits, formatMoney, parseDecimal, sum, toDecimal } from "@/lib/money";
import { allPages } from "./pages";

export interface Proposal { settlementId: string; amountMinor: string; iPay: boolean; iProposed: boolean }
export interface Debt {
  groupId: string; me: string; accountId: string; name: string; currency: string;
  /** Positive when the other person owes me. */
  netMinor: bigint;
  /** The debt without what is in open proposals already. */
  availableMinor: bigint;
  /** They were reminded. From then on they can be again. */
  nextReminderTime?: string;
  proposals: Proposal[];
}
export interface GroupDebts { groupId: string; title?: string; debts: Debt[] }

/** One's own direct debts and claims in this group, with the payments that wait for an answer. Only these can be settled. */
export function toDebts(groupId: string, me: string, all: Schemas["Obligation"][], settlements: Schemas["Settlement"][]): Debt[] {
  const proposals = settlements.filter((s) => s.payerAccountId === me || s.payeeAccountId === me);
  const other = (s: Schemas["Settlement"]) => (s.payerAccountId === me ? s.payeeAccountId : s.payerAccountId);
  const obligations = all.filter((o) => o.groupId === groupId);
  // An expense may have been voided after a payment was proposed. Then there is a proposal without a debt.
  const people = new Set([...obligations.map((o) => o.counterpartyAccountId), ...proposals.map(other)]);
  return [...people].map((accountId) => {
    const obligation = obligations.find((o) => o.counterpartyAccountId === accountId);
    const mine = proposals.filter((s) => other(s) === accountId);
    const net = BigInt(obligation?.netMinor ?? 0);
    const debtor = net > 0n ? accountId : me;
    const rest = absolute(net) - sum(mine.filter((s) => s.payerAccountId === debtor).map((s) => BigInt(s.amountMinor)));
    return {
      groupId, me, accountId, netMinor: net, availableMinor: rest > 0n ? rest : 0n,
      name: obligation?.counterpartyDisplayName || mine[0]?.counterpartyDisplayName || "Unknown person",
      currency: obligation?.currencyCode ?? mine[0]!.currencyCode,
      ...(obligation?.nextReminderTime && { nextReminderTime: obligation.nextReminderTime }),
      proposals: mine.map((s) => ({ settlementId: s.settlementId, amountMinor: s.amountMinor, iPay: s.payerAccountId === me, iProposed: s.proposerAccountId === me })),
    };
  });
}

/** Also works after leaving the group, and when it is suspended or closed. */
export async function debtsIn(api: ApiClient, groupId: string, me: string, obligations: Schemas["Obligation"][]): Promise<Debt[]> {
  const open = await allPages(async (pageToken) => {
    const { settlements, nextPageToken } = await unwrap(api.GET("/v1/groups/{groupId}/settlements", {
      params: { path: { groupId }, query: { status: "SETTLEMENT_STATUS_PROPOSED", pageSize: 100, pageToken } },
    }));
    return { items: settlements, next: nextPageToken };
  });
  return toDebts(groupId, me, obligations, open);
}

/** In all groups, also in those that this person has left or that have closed. */
export async function loadAllDebts(api: ApiClient): Promise<GroupDebts[]> {
  const [{ account }, { obligations }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/me/obligations"))]);
  if (!account) throw new Error("the API returned no account");
  return Promise.all([...new Set(obligations.map((o) => o.groupId))].map(async (groupId) => {
    const [title, debts] = await Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })).then(({ group }) => group?.name, (error: unknown) => {
        if (!(error instanceof ApiError) || error.status === 401) throw error;
        // A former member no longer learns the group's name. Any other failure must not say that they have left.
        return error.status === 403 || error.status === 404 ? "A group you are no longer in" : undefined;
      }),
      debtsIn(api, groupId, account.accountId, obligations),
    ]);
    return { groupId, title: title ?? "A group whose name is unavailable now", debts };
  }));
}

/** Money that this person owes me, and has not said to have paid. */
export const canRemind = ({ netMinor, availableMinor }: Debt) => netMinor > 0n && availableMinor > 0n;

export function describeDebt({ name, currency, netMinor }: Debt): string {
  if (netMinor === 0n) return `You and ${name} owe each other nothing`;
  const amount = formatMoney(absolute(netMinor), currency);
  return netMinor < 0n ? `You owe ${name} ${amount}` : `${name} owes you ${amount}`;
}

export function describeProposal({ name, currency }: Debt, { amountMinor, iPay }: Proposal): string {
  const amount = formatMoney(amountMinor, currency);
  return iPay ? `You paid ${name} ${amount}` : `${name} paid you ${amount}`;
}

/** What to send for a typed payment, or what is wrong with it. */
export function readPayment(debt: Debt, text: string): { problem: string } | { body: Required<Schemas["ProposeSettlementBody"]> } {
  const digits = currencyDigits(debt.currency);
  const amount = parseDecimal(text, digits);
  if (!amount) return { problem: `Enter an amount such as ${toDecimal(12n * 10n ** BigInt(digits), digits)}, without commas.` };
  if (amount > debt.availableMinor) return { problem: `At most ${formatMoney(debt.availableMinor, debt.currency)} can be recorded now.` };
  const [payerAccountId, payeeAccountId] = debt.netMinor < 0n ? [debt.me, debt.accountId] : [debt.accountId, debt.me];
  return { body: { payerAccountId, payeeAccountId, amountMinor: String(amount) } };
}
