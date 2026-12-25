import type { Metadata } from "next";
import Link from "@/components/link";
import { Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { allMembers } from "@/server/pages";
import { Places } from "./places";

export const metadata: Metadata = { title: "Map" };

const CLOSED: Record<string, string> = {
  FEATURE_DISABLED: "The map is switched off for this group.",
  GROUP_NOT_ACTIVE: "The map of this group cannot be opened in its current state.",
  AGE_NOT_ELIGIBLE: "You do not meet the age requirement for the map of this group.",
};

export default async function LocationPage({ params }: PageProps<"/groups/[groupId]/location">) {
  const { groupId } = await params;
  const { me, group, pins, names } = await asMember(`/groups/${encodeURIComponent(groupId)}/location`, async (api) => {
    const inGroup = { params: { path: { groupId } } };
    const [{ account }, { group }, members, pins] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", inGroup)),
      allMembers(api, groupId),
      unwrap(api.GET("/v1/groups/{groupId}/location/pins", inGroup)).then((list) => list.pins, (error: unknown) => {
        if (error instanceof ApiError && CLOSED[error.reason]) return error.reason;
        throw error;
      }),
    ]);
    if (!account || !group) throw new Error("the API returned no group or account");
    const names = await loadNames(api, members.map((m) => m.accountId));
    return { me: account, group, pins, names: { ...Object.fromEntries(names ?? []), [account.accountId]: `${account.displayName} (you)` } };
  });

  return (
    <>
      <p className="mb-3"><Link href={`/groups/${group.groupId}`} className="text-accent underline">Back to {group.name}</Link></p>
      <PageHeader title="Map" />
      {typeof pins === "string" ? <Notice>{CLOSED[pins]}</Notice> : (
        <Places groupId={group.groupId} groupName={group.name} me={me.accountId} names={names} pins={pins} hasMap={!!config().mapOrigin} isActive={group.status === "GROUP_STATUS_ACTIVE"} />
      )}
    </>
  );
}
