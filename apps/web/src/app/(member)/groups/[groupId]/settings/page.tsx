import type { Metadata } from "next";
import { Card, Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { colourOf } from "@/lib/colours";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { picturesOf } from "@/server/pictures";
import { GroupForm } from "./group-form";
import { GroupPictures } from "./group-pictures";

export const metadata: Metadata = { title: "Group settings" };

export default async function GroupSettingsPage({ params }: PageProps<"/groups/[groupId]/settings">) {
  const { groupId } = await params;
  const { me, group, photos } = await asMember(`/groups/${encodeURIComponent(groupId)}/settings`, async (api) => {
    const [{ account }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }))]);
    if (!account || !group) throw new Error("the API returned no group or account");
    // Only for the choice of a picture. The rest of the page works without them, for example while photos are switched off.
    const photos = config().storageOrigin && group.ownerAccountId === account.accountId
      ? await unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { path: { groupId }, query: { pageSize: 24 } } })).then((album) => album.photos, () => undefined) : undefined;
    return { me: account.accountId, group, photos };
  });
  const isUsable = group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";
  return (
    <>
      <PageHeader title="Group settings">Everybody in {group.name} sees these.</PageHeader>
      {group.ownerAccountId === me && isUsable
        ? (
          <>
            {photos && (
              <GroupPictures
                groupId={group.groupId} name={group.name} colour={colourOf(group)} version={group.version} {...picturesOf(group)}
                photos={photos.filter((photo) => photo.thumbnailReady).map(({ photoId, caption }, i) => ({ photoId, label: caption || `Photo ${i + 1}` }))}
              />
            )}
            <GroupForm groupId={group.groupId} name={group.name} description={group.description} colour={colourOf(group)} version={group.version} />
          </>
        )
        : <Card><Notice>{isUsable ? "Only the owner of the group can change them." : "They cannot be changed in the group's current state."}</Notice></Card>}
    </>
  );
}
