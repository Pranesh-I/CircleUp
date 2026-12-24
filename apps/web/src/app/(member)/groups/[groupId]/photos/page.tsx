import type { Metadata } from "next";
import { Card, Notice, PageHeader, Pagination } from "@/components/ui";
import Link from "@/components/link";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatBytes, formatTime } from "@/lib/format";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { Gallery } from "./gallery";

export const metadata: Metadata = { title: "Photos" };

/** States of the group, not failures: the page explains them. */
const CLOSED = new Set(["FEATURE_DISABLED", "GROUP_NOT_ACTIVE"]);

export default async function PhotosPage({ params, searchParams }: PageProps<"/groups/[groupId]/photos">) {
  const { groupId } = await params;
  const { page } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}/photos`;
  const { group, album } = await asMember(path, async (api) => {
    const inGroup = { path: { groupId } };
    const { group } = await unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup }));
    if (!group) throw new Error("the API returned no group");
    try {
      const [list, storage] = await Promise.all([
        unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { ...inGroup, query: { pageSize: 24, pageToken } } })),
        unwrap(api.GET("/v1/groups/{groupId}/storage", { params: inGroup })),
      ]);
      return { group, album: { ...list, storage, names: await loadNames(api, list.photos.map((p) => p.uploaderAccountId)) } };
    } catch (error) {
      if (error instanceof ApiError && CLOSED.has(error.reason)) return { group, album: error.reason };
      throw error;
    }
  });

  return (
    <>
      <p className="mb-3"><Link href={`/groups/${group.groupId}`} className="text-accent underline">Back to {group.name}</Link></p>
      <PageHeader title="Photos">Only members of {group.name} can see them.</PageHeader>
      {typeof album === "string" ? (
        <Card><p>{album === "FEATURE_DISABLED" ? "Photos are switched off for this group." : "The photos of this group cannot be opened in its current state."}</p></Card>
      ) : !config().storageOrigin ? (
        <Card><p>Photos are not set up on this server.</p></Card>
      ) : (
        <>
          <Storage used={Number(album.storage.usedBytes) + Number(album.storage.reservedBytes)} limit={Number(album.storage.limitBytes)} />
          {!album.names && <Notice>Names are temporarily unavailable.</Notice>}
          {album.photos.length === 0 ? <Card><p className="text-muted">There are no photos {pageToken ? "on this page" : "yet"}.</p></Card> : (
            <Gallery
              photos={album.photos.map((photo) => ({
                groupId: group.groupId, photoId: photo.photoId, caption: photo.caption, contentType: photo.contentType,
                uploader: album.names?.get(photo.uploaderAccountId) || "Unknown member", added: formatTime(photo.createTime),
                byteSize: Number(photo.byteSize), width: photo.width, height: photo.height, thumbnailReady: photo.thumbnailReady,
              }))}
            />
          )}
          <Pagination path={path} current={pageToken} next={album.nextPageToken} />
        </>
      )}
    </>
  );
}

/** Space that running uploads hold counts as used, as it does for the next upload. */
function Storage({ used, limit }: { used: number; limit: number }) {
  return (
    <div className="mb-6 max-w-md">
      <label htmlFor="storage" className="text-sm text-muted">{formatBytes(used)} of {formatBytes(limit)} used</label>
      <progress id="storage" value={Math.min(used, limit)} max={limit || 1} className="block h-2 w-full accent-accent" />
    </div>
  );
}
