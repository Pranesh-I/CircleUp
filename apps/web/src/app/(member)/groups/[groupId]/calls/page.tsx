import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OpenCall } from "@/components/open-call";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { BackLink, Card, Notice, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { CLOSED, describeLength, isOver, kindOf, listNames, withStatus } from "@/lib/calls";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { StartCall } from "./start-call";

export const metadata: Metadata = { title: "Calls" };

export default async function CallsPage({ params, searchParams }: PageProps<"/groups/[groupId]/calls">) {
  if (!config().livekitOrigin) notFound();
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}/calls`;
  const { me, group, calls, names } = await asMember(path, async (api) => {
    const inGroup = { path: { groupId } };
    const [{ account }, { group }, calls] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup })),
      Promise.all([
        // A group has one open call at most, and it is the newest.
        unwrap(api.GET("/v1/groups/{groupId}/calls", { params: { ...inGroup, query: { pageSize: 1 } } })),
        unwrap(api.GET("/v1/groups/{groupId}/calls", { params: { ...inGroup, query: { status: "CALL_STATUS_ENDED", pageSize: 20, pageToken } } })),
      ]).then(([{ calls: [newest] }, earlier]) => ({ open: newest && !isOver(newest) ? newest : undefined, earlier }), (error: unknown) => {
        if (error instanceof ApiError && CLOSED[error.reason]) return error.reason;
        throw error;
      }),
    ]);
    if (!account || !group) throw new Error("the API returned no group or account");
    const shown = typeof calls === "string" ? [] : [...calls.earlier.calls, ...(calls.open ? [calls.open] : [])];
    const names = await loadNames(api, shown.flatMap((call) => [call.initiatorAccountId, ...call.participants.map((p) => p.accountId)]).filter(Boolean));
    return { me: account, group, calls, names };
  });
  const nameOf = (id: string) => (id === me.accountId ? "you" : names?.get(id) || "an unknown member");
  const isActive = group.status === "GROUP_STATUS_ACTIVE";

  return (
    <>
      <RefreshOnReturn />
      <BackLink href={`/groups/${group.groupId}`}>Back to {group.name}</BackLink>
      <PageHeader title="Calls" />
      {typeof calls === "string" ? <Notice>{CLOSED[calls]}</Notice> : (
        <>
          {calls.open ? <OpenCall call={calls.open} me={me.accountId} names={names} />
            : isActive ? <StartCall groupId={group.groupId} /> : <Notice>Calls can be started while the group is active.</Notice>}
          {!names && <Notice>Names are temporarily unavailable.</Notice>}
          <Card title="Earlier calls">
            {calls.earlier.calls.length === 0 ? <p className="text-muted">{pageToken ? "There are no calls on this page." : "There were no calls yet."}</p> : (
              <ul className="divide-y divide-line">
                {calls.earlier.calls.map((call) => {
                  const came = withStatus(call, "LEFT").concat(withStatus(call, "REMOVED").filter((id) => call.participants.some((p) => p.accountId === id && p.joinTime)));
                  return (
                    <li key={call.callId} className="py-3">
                      <p className="font-medium break-words">{kindOf(call)}, started by {call.eventId ? "an event" : nameOf(call.initiatorAccountId)}</p>
                      <p className="text-sm text-muted">{describeLength(call)}</p>
                      <p className="text-sm break-words text-muted">{came.length ? `In the call: ${listNames(came.map(nameOf))}` : "Nobody joined"}</p>
                    </li>
                  );
                })}
              </ul>
            )}
            <Pagination path={path} current={pageToken} next={calls.earlier.nextPageToken} />
          </Card>
        </>
      )}
    </>
  );
}
