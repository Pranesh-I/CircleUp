import type { Metadata } from "next";
import { Card, Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { colourOf } from "@/lib/colours";
import { asMember } from "@/server/member";
import { GroupForm } from "./group-form";

export const metadata: Metadata = { title: "Group settings" };

export default async function GroupSettingsPage({ params }: PageProps<"/groups/[groupId]/settings">) {
  const { groupId } = await params;
  const { me, group } = await asMember(`/groups/${encodeURIComponent(groupId)}/settings`, async (api) => {
    const [{ account }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }))]);
    if (!account || !group) throw new Error("the API returned no group or account");
    return { me: account.accountId, group };
  });
  const isUsable = group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";
  return (
    <>
      <PageHeader title="Group settings">Everybody in {group.name} sees these.</PageHeader>
      {group.ownerAccountId === me && isUsable
        ? <GroupForm groupId={group.groupId} name={group.name} description={group.description} colour={colourOf(group)} version={group.version} />
        : <Card><Notice>{isUsable ? "Only the owner of the group can change them." : "They cannot be changed in the group's current state."}</Notice></Card>}
    </>
  );
}
