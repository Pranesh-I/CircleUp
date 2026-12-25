import type { Metadata } from "next";
import Link from "@/components/link";
import { Badge, Card, PageHeader, Pagination } from "@/components/ui";
import { type Schemas, unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";

export const metadata: Metadata = { title: "Payments" };

const STATUS: Partial<Record<Schemas["SettlementStatus"], string>> = {
  SETTLEMENT_STATUS_PROPOSED: "Not confirmed yet", SETTLEMENT_STATUS_CONFIRMED: "Confirmed", SETTLEMENT_STATUS_REJECTED: "Rejected", SETTLEMENT_STATUS_CANCELLED: "Withdrawn",
};

export default async function PaymentsPage({ params, searchParams }: PageProps<"/groups/[groupId]/expenses/payments">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const back = `/groups/${encodeURIComponent(groupId)}/expenses`;
  const path = `${back}/payments`;
  const { me, settlements, nextPageToken, names } = await asMember(path, async (api) => {
    const [{ account }, list] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}/settlements", { params: { path: { groupId }, query: { pageSize: 20, pageToken } } })),
    ]);
    if (!account) throw new Error("the API returned no account");
    return { me: account.accountId, ...list, names: await loadNames(api, list.settlements.flatMap((s) => [s.payerAccountId, s.payeeAccountId])) };
  });
  const nameOf = (id: string, s: Schemas["Settlement"], mine: string) => {
    if (id === me) return mine;
    const isMine = s.payerAccountId === me || s.payeeAccountId === me;
    return names?.get(id) || (isMine && s.counterpartyDisplayName) || "Unknown member";
  };
  return (
    <>
      <p className="mb-3"><Link href={back} className="text-accent underline">Back to expenses</Link></p>
      <PageHeader title="Payments">Payments that people recorded. They were made outside CircleUp.</PageHeader>
      <Card>
        {settlements.length === 0 ? <p className="text-muted">There are no payments {pageToken ? "on this page" : "yet"}.</p> : (
          <ul className="divide-y divide-line">
            {settlements.map((s) => (
              <li key={s.settlementId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="break-words">{nameOf(s.payerAccountId, s, "You")} paid {nameOf(s.payeeAccountId, s, "you")} {formatMoney(s.amountMinor, s.currencyCode)}</p>
                  <p className="text-sm text-muted">Recorded {formatTime(s.createTime)}</p>
                </div>
                <Badge>{STATUS[s.status] ?? "Unknown status"}</Badge>
              </li>
            ))}
          </ul>
        )}
        <Pagination path={path} current={pageToken} next={nextPageToken} />
      </Card>
    </>
  );
}
