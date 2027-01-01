import "server-only";
import type { Debt, Proposal } from "@/components/debt-list";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { sum } from "@/lib/money";
import { allPages } from "./pages";

/** The caller's own open proposals in one group. Also works after leaving it, and when it is suspended or closed. */
async function openProposals(api: ApiClient, groupId: string, me: string): Promise<Schemas["Settlement"][]> {
  const found = await allPages(async (pageToken) => {
    const { settlements, nextPageToken } = await unwrap(api.GET("/v1/groups/{groupId}/settlements", {
      params: { path: { groupId }, query: { status: "SETTLEMENT_STATUS_PROPOSED", pageSize: 100, pageToken } },
    }));
    return { items: settlements, next: nextPageToken };
  });
  return found.filter((s) => s.payerAccountId === me || s.payeeAccountId === me);
}

/** The caller's direct debts and claims with the payments that wait for an answer, in this group. */
export async function debtsIn(api: ApiClient, groupId: string, me: string, all: Schemas["Obligation"][]): Promise<Debt[]> {
  const proposals = await openProposals(api, groupId, me);
  const other = (s: Schemas["Settlement"]) => (s.payerAccountId === me ? s.payeeAccountId : s.payerAccountId);
  const obligations = all.filter((o) => o.groupId === groupId);
  // An expense may have been voided after a payment was proposed. Then there is a proposal without a debt.
  const people = new Set([...obligations.map((o) => o.counterpartyAccountId), ...proposals.map(other)]);
  return [...people].map((accountId) => {
    const obligation = obligations.find((o) => o.counterpartyAccountId === accountId);
    const mine = proposals.filter((s) => other(s) === accountId);
    const net = BigInt(obligation?.netMinor ?? 0);
    const debtor = net > 0n ? accountId : me;
    const waiting = sum(mine.filter((s) => s.payerAccountId === debtor).map((s) => BigInt(s.amountMinor)));
    const rest = (net < 0n ? -net : net) - waiting;
    return {
      groupId, me, accountId, netMinor: String(net), availableMinor: String(rest > 0n ? rest : 0n),
      name: obligation?.counterpartyDisplayName || mine[0]?.counterpartyDisplayName || "Unknown person",
      currency: obligation?.currencyCode ?? mine[0]!.currencyCode,
      nextReminderTime: obligation?.nextReminderTime,
      proposals: mine.map((s): Proposal => ({ settlementId: s.settlementId, amountMinor: s.amountMinor, iPay: s.payerAccountId === me, iProposed: s.proposerAccountId === me })),
    };
  });
}
