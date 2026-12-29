import type { Metadata } from "next";
import { DebtList } from "@/components/debt-list";
import { Face } from "@/components/face";
import { Icon } from "@/components/icon";
import Link from "@/components/link";
import { Odometer } from "@/components/moving-text";
import { Badge, ButtonLink, Card, Columns, Empty, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ownColour } from "@/lib/colours";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { closedReason } from "@/server/closed";
import { debtsIn } from "@/server/debts";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({ params, searchParams }: PageProps<"/groups/[groupId]/expenses">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}/expenses`;
  const { me, myName, group, debts, book } = await asMember(path, async (api) => {
    const inGroup = { path: { groupId } };
    const [{ account }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup }))]);
    if (!account || !group) throw new Error("the API returned no group or account");
    const me = account.accountId;
    const debts = unwrap(api.GET("/v1/me/obligations")).then(({ obligations }) => debtsIn(api, group.groupId, me, obligations));
    const book = Promise.all([
      unwrap(api.GET("/v1/groups/{groupId}/expenses", { params: { ...inGroup, query: { pageSize: 20, pageToken } } })),
      unwrap(api.GET("/v1/groups/{groupId}/balances", { params: inGroup })),
      unwrap(api.GET("/v1/groups/{groupId}/debts", { params: inGroup })),
    ]).then(async ([list, { balances, currencyCode }, { debts: suggested }]) => ({
      ...list, balances, currencyCode, suggested,
      names: await loadNames(api, [...balances.map((b) => b.accountId), ...list.expenses.map((e) => e.payerAccountId)]),
    })).catch((error: unknown) => {
      const reason = closedReason(error);
      if (reason) return reason; // One's own debts can still be settled.
      throw error;
    });
    const [mine, shown] = await Promise.all([debts, book]);
    return { me, myName: account.displayName, group, debts: mine, book: shown };
  });
  const isOpen = typeof book !== "string";
  const nameOf = (id: string) => (id === me ? "You" : (isOpen && book.names?.get(id)) || "Unknown member");

  const myNet = BigInt((isOpen && book.balances.find((one) => one.accountId === me)?.netMinor) || 0);

  return (
    <>
      <PageHeader title="Expenses" action={isOpen && group.status === "GROUP_STATUS_ACTIVE" && <ButtonLink href={`${path}/new`}><Icon name="plus" />Add an expense</ButtonLink>}>
        Who paid, who takes part, and who owes whom.
      </PageHeader>
      {!isOpen && <Notice>{book === "FEATURE_DISABLED" ? "Expenses are switched off for this group." : "The expenses of this group cannot be opened in its current state."} You can still settle your own debts.</Notice>}
      {isOpen && !book.names && <Notice>Names are temporarily unavailable.</Notice>}
      {isOpen && group.status !== "GROUP_STATUS_ACTIVE" && <Notice>Expenses can be added while the group is active.</Notice>}

      <Columns side={isOpen && (
        <>
          {book.currencyCode && (
            <Card title="Balances">
              <ul className="divide-y divide-line">
                {book.balances.map(({ accountId, netMinor }) => {
                  const net = BigInt(netMinor);
                  const [getsBack, owes] = accountId === me ? ["Get back", "Owe"] : ["Gets back", "Owes"];
                  return (
                    <li key={accountId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <span className="flex min-w-0 items-center gap-3"><span className={`face-frame colour-${ownColour(accountId)}`}><Face name={accountId === me ? myName : nameOf(accountId)} /></span><span className="min-w-0 break-words">{nameOf(accountId)}</span></span>
                      <span>{net === 0n ? "Even" : `${net > 0n ? getsBack : owes} ${formatMoney(net > 0n ? net : -net, book.currencyCode)}`}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {book.suggested.length > 0 && (
            <Card title="Fewer payments">
              <p className="mb-3 text-muted">
                With these payments everybody would be even. This is only a suggestion: CircleUp records payments only between two people who
                directly owe each other, up to the amount shown under “Your debts”.
              </p>
              <ul className="list-disc pl-5">
                {book.suggested.map((debt) => (
                  <li key={`${debt.debtorAccountId} ${debt.creditorAccountId}`} className="py-1 break-words">
                    {nameOf(debt.debtorAccountId)} → {debt.creditorAccountId === me ? "you" : nameOf(debt.creditorAccountId)}: {formatMoney(debt.amountMinor, book.currencyCode)}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}>
      <Card title="Your debts in this group">
        {isOpen && book.currencyCode && <p className="mb-3 text-muted">{myNet > 0n ? "You are owed in total" : myNet < 0n ? "You owe in total" : "You are even"} <span className="block font-display text-[2.75rem] leading-12 font-extrabold text-ink"><Odometer>{formatMoney(myNet < 0n ? -myNet : myNet, book.currencyCode)}</Odometer></span></p>}
        {debts.length === 0 ? <p className="text-muted">You owe nothing here, and nobody owes you anything.</p> : <DebtList debts={debts} />}
        <p className="mt-4"><ButtonLink href={`${path}/payments`} variant="secondary">All payments</ButtonLink></p>
      </Card>

      {isOpen && (
          <Card title="Expenses">
            {book.expenses.length === 0 ? <Empty icon="money">There are no expenses {pageToken ? "on this page" : "yet"}.</Empty> : (
              <ul className="divide-y divide-line">
                {book.expenses.map((expense) => {
                  const isVoided = expense.status === "EXPENSE_STATUS_VOIDED";
                  const share = expense.shares.find((one) => one.accountId === me)?.amountMinor;
                  return (
                    <li key={expense.expenseId} className="relative flex hover:bg-tint flex-wrap items-center justify-between gap-2 py-3">
                      <div className="min-w-0">
                        <Link href={`${path}/${expense.expenseId}`} className="font-medium break-words text-accent after:absolute after:inset-0">{expense.description}</Link>
                        <p className="text-sm break-words text-muted">{nameOf(expense.payerAccountId)} paid, {formatDate(expense.expenseTime)}</p>
                      </div>
                      <div className="sm:text-right">
                        <p className="flex flex-wrap items-center gap-3 sm:justify-end">
                          {isVoided && <Badge>Voided</Badge>}
                          <span className={isVoided ? "text-muted line-through" : "font-medium"}>{formatMoney(expense.amountMinor, expense.currencyCode)}</span>
                        </p>
                        {share && !isVoided && <p className="text-sm text-muted">Your share {formatMoney(share, expense.currencyCode)}</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <Pagination path={path} current={pageToken} next={book.nextPageToken} />
          </Card>
      )}
      </Columns>
    </>
  );
}
