import type { Metadata } from "next";
import { Card, Notice, PageHeader } from "@/components/ui";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { colourOf } from "@/lib/colours";
import { GROUP_PICTURE } from "@/lib/photo-upload";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { picturesOf } from "@/server/pictures";
import { uploadLimits } from "@/server/upload-limits";
import { GroupForm } from "./group-form";
import { GroupPictures } from "./group-pictures";

export const metadata: Metadata = { title: "Group settings" };

export default async function GroupSettingsPage({ params }: PageProps<"/groups/[groupId]/settings">) {
  const { groupId } = await params;
  const { me, group, pictures } = await asMember(`/groups/${encodeURIComponent(groupId)}/settings`, async (api) => {
    const [{ account }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }))]);
    if (!account || !group) throw new Error("the API returned no group or account");
    // Only for the pictures. The rest of the page works without them, for example while photos are switched off.
    const pictures = config().storageOrigin && group.ownerAccountId === account.accountId ? await loadPictures(api, group) : undefined;
    return { me: account.accountId, group, pictures };
  });
  const isUsable = group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";
  return (
    <>
      <PageHeader title="Group settings">Everybody in {group.name} sees these.</PageHeader>
      {group.ownerAccountId === me && isUsable
        ? (
          <>
            {pictures && <GroupPictures groupId={group.groupId} name={group.name} colour={colourOf(group)} version={group.version} {...picturesOf(group)} {...pictures} />}
            <GroupForm groupId={group.groupId} name={group.name} description={group.description} colour={colourOf(group)} version={group.version} />
          </>
        )
        : <Card><Notice>{isUsable ? "Only the owner of the group can change them." : "They cannot be changed in the group's current state."}</Notice></Card>}
    </>
  );
}

/** What may be uploaded, and which of the present pictures were added here. Undefined while photos are switched off or cannot be read. */
async function loadPictures(api: ApiClient, { groupId, picturePhotoId, bannerPhotoId }: Schemas["Group"]) {
  const present = [picturePhotoId, bannerPhotoId].filter((id): id is string => Boolean(id));
  const [rules, captions] = await Promise.all([
    unwrap(api.GET("/v1/groups/{groupId}/rules", { params: { path: { groupId } } })).then((answer) => answer.rules, () => undefined),
    Promise.all(present.map((photoId) => unwrap(api.GET("/v1/groups/{groupId}/photos/{photoId}", { params: { path: { groupId, photoId } } })).then(({ photo }) => photo?.caption, () => undefined))),
  ]);
  if (!rules?.imagesEnabled) return undefined;
  return { ...uploadLimits(rules), added: present.filter((_, i) => captions[i] === GROUP_PICTURE) };
}
