import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Time } from "@/components/time";
import { BackLink, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { CLOSED, describeLength, isOver, kindOf } from "@/lib/calls";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { allMembers } from "@/server/pages";
import { CallRoom } from "./call-room";

export const metadata: Metadata = { title: "Call" };

/** The only page with a microphone, a camera and a connection to LiveKit: see src/proxy.ts. So links lead here with a full page load. */
export default async function CallPage({ params }: PageProps<"/groups/[groupId]/calls/[callId]">) {
  const { livekitOrigin } = config();
  if (!livekitOrigin) notFound();
  const { groupId, callId } = await params;
  const back = `/groups/${encodeURIComponent(groupId)}/calls`;
  const { me, group, call, names } = await asMember(`${back}/${encodeURIComponent(callId)}`, async (api) => {
    const inGroup = { path: { groupId } };
    const [{ account }, { group }, { call }, members] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup })),
      unwrap(api.GET("/v1/groups/{groupId}/calls/{callId}", { params: { path: { groupId, callId } } })).catch((error: unknown) => {
        if (error instanceof ApiError && CLOSED[error.reason]) redirect(back); // The list explains it.
        throw error;
      }),
      allMembers(api, groupId),
    ]);
    if (!account || !group || !call) throw new Error("the API returned no group, account or call");
    const names = await loadNames(api, [...members.map((m) => m.accountId), call.initiatorAccountId, ...call.participants.map((p) => p.accountId)].filter(Boolean));
    return { me: account, group, call, names: { ...Object.fromEntries(names ?? []), [account.accountId]: `${account.displayName} (you)` } };
  });

  return (
    <>
      <BackLink href={back}>Back to calls</BackLink>
      <PageHeader title={kindOf(call)}>
        <p>{group.name}</p>
        {isOver(call) && <p><Time at={call.startTime} />{describeLength(call)}</p>}
      </PageHeader>
      <CallRoom call={call} me={me.accountId} canEnd={call.initiatorAccountId === me.accountId || group.ownerAccountId === me.accountId} names={names} livekitOrigin={livekitOrigin} />
    </>
  );
}
