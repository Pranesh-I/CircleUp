import type { Metadata } from "next";
import { ButtonLink, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { asMember } from "@/server/member";

export const metadata: Metadata = { title: "Group" };

export default async function GroupPage({ params }: PageProps<"/groups/[groupId]">) {
  const { groupId } = await params;
  const { group } = await asMember(`/groups/${encodeURIComponent(groupId)}`, (api) => unwrap(
    api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }),
  ));
  return <PageHeader title={group?.name} action={<ButtonLink href={`/groups/${groupId}/invitations`}>Invite people</ButtonLink>} />;
}
