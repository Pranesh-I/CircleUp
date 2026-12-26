import type { Metadata } from "next";
import { Card, Columns, Notice, PageHeader, Pagination, ProgressBar } from "@/components/ui";
import { type Schemas, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatBytes, formatDate, formatTime } from "@/lib/format";
import { MAXIMUM_PHOTO_BYTES, PHOTO_TYPES } from "@/lib/photo-upload";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { Gallery } from "./gallery";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Photos" };

/** States of the group, not failures: the page explains them. */
const CLOSED = new Set(["FEATURE_DISABLED", "GROUP_NOT_ACTIVE"]);

export default async function PhotosPage({ params, searchParams }: PageProps<"/groups/[groupId]/photos">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}/photos`;
  const { me, group, album } = await asMember(path, async (api) => {
    const inGroup = { path: { groupId } };
    const [{ account: me }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup }))]);
    if (!me || !group) throw new Error("the API returned no group or account");
    try {
      const [list, storage, rules] = await Promise.all([
        unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { ...inGroup, query: { pageSize: 24, pageToken } } })),
        unwrap(api.GET("/v1/groups/{groupId}/storage", { params: inGroup })),
        // For hints in the form only. Media applies the rules itself.
        unwrap(api.GET("/v1/groups/{groupId}/rules", { params: inGroup })).then((r) => r.rules, () => undefined),
      ]);
      return { me, group, album: { ...list, storage, limits: uploadLimits(rules), names: await loadNames(api, list.photos.map((p) => p.uploaderAccountId)) } };
    } catch (error) {
      if (error instanceof ApiError && CLOSED.has(error.reason)) return { me, group, album: error.reason };
      throw error;
    }
  });

  return (
    <>
      <PageHeader title="Photos">Every photo shared in {group.name}. Only its members can see them.</PageHeader>
      {typeof album === "string" ? (
        <Card><p>{album === "FEATURE_DISABLED" ? "Photos are switched off for this group." : "The photos of this group cannot be opened in its current state."}</p></Card>
      ) : !config().storageOrigin ? (
        <Card><p>Photos are not set up on this server.</p></Card>
      ) : (
        <Columns isSideFirst side={(
          <>
          <Card title="Add a photo">
            {group.status === "GROUP_STATUS_ACTIVE" ? <UploadForm groupId={group.groupId} {...album.limits} />
            : <p className="text-muted">Photos can be added while the group is active. The ones that are here stay visible.</p>}
          </Card>
          <Storage used={Number(album.storage.usedBytes) + Number(album.storage.reservedBytes)} limit={Number(album.storage.limitBytes)} />
          </>
        )}>
          {!album.names && <Notice>Names are temporarily unavailable.</Notice>}
          {/* Also without photos: it says that the last one was deleted. */}
          <Gallery
            photos={album.photos.map((photo) => ({
              groupId: group.groupId, photoId: photo.photoId, caption: photo.caption, contentType: photo.contentType,
              uploader: album.names?.get(photo.uploaderAccountId) || "Unknown member", added: formatTime(photo.createTime), day: formatDate(photo.createTime), isMine: photo.uploaderAccountId === me.accountId,
              byteSize: Number(photo.byteSize), width: photo.width, height: photo.height, thumbnailReady: photo.thumbnailReady,
              canDelete: photo.uploaderAccountId === me.accountId || group.ownerAccountId === me.accountId,
            }))}
          />
          {album.photos.length === 0 && <Card><p className="text-muted">There are no photos {pageToken ? "on this page" : "yet"}.</p></Card>}
          <Pagination path={path} current={pageToken} next={album.nextPageToken} />
        </Columns>
      )}
    </>
  );
}

const TYPES: Partial<Record<Schemas["ImageType"], string>> = { IMAGE_TYPE_JPEG: "image/jpeg", IMAGE_TYPE_PNG: "image/png", IMAGE_TYPE_WEBP: "image/webp" };

function uploadLimits(rules: Schemas["RuleSet"] | undefined): { types: string[]; maximumBytes: number } {
  const accepted = (rules?.acceptedImageTypes ?? []).flatMap((type) => TYPES[type] ?? []);
  return {
    types: accepted.length ? accepted : [...PHOTO_TYPES],
    maximumBytes: Math.min(Number(rules?.maximumImageBytes ?? MAXIMUM_PHOTO_BYTES), MAXIMUM_PHOTO_BYTES),
  };
}

/** Space that running uploads hold counts as used, as it does for the next upload. */
function Storage({ used, limit }: { used: number; limit: number }) {
  return (
    <div className="mb-6 max-w-[35rem]">
      <label htmlFor="storage" className="text-sm text-muted">{formatBytes(used)} of {formatBytes(limit)} used</label>
      <ProgressBar id="storage" value={Math.min(used, limit)} max={limit || 1} />
    </div>
  );
}
