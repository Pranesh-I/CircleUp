import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, Columns, Notice, PageHeader, ProgressBar } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatBytes } from "@/lib/format";
import { loadCandidates } from "@/lib/memories";
import { GROUP_PICTURE } from "@/lib/photo-upload";
import { config } from "@/server/config";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { uploadLimits } from "@/server/upload-limits";
import { Folders } from "./folders";
import { Gallery } from "./gallery";
import { Memories } from "./memories";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Photos" };

/** States of the group, not failures: the page explains them. */
const CLOSED = new Set(["FEATURE_DISABLED", "GROUP_NOT_ACTIVE"]);

export default async function PhotosPage({ params, searchParams }: PageProps<"/groups/[groupId]/photos">) {
  const { groupId } = await params;
  const { page, folder } = await searchParams;
  const pageToken = typeof page === "string" ? page : undefined;
  const folderId = typeof folder === "string" && folder ? folder : undefined;
  const path = `/groups/${encodeURIComponent(groupId)}/photos`;
  const now = new Date().getTime();
  const { me, group, album, memories } = await asMember(path, async (api) => {
    const inGroup = { path: { groupId } };
    const [{ account: me }, { group }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: inGroup }))]);
    if (!me || !group) throw new Error("the API returned no group or account");
    try {
      const [list, storage, rules, folders, memories] = await Promise.all([
        unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { ...inGroup, query: { pageSize: 24, pageToken, folderId } } })),
        unwrap(api.GET("/v1/groups/{groupId}/storage", { params: inGroup })),
        // For hints in the form only. Media applies the rules itself.
        unwrap(api.GET("/v1/groups/{groupId}/rules", { params: inGroup })).then((r) => r.rules, () => undefined),
        unwrap(api.GET("/v1/groups/{groupId}/folders", { params: inGroup })).then((answer) => answer.folders),
        // An extra on the first page. The album works without it.
        pageToken || folderId ? undefined : loadCandidates(api, groupId, group.createTime, now).catch(() => undefined),
      ]);
      return { me, group, memories, album: { ...list, storage, folders, limits: uploadLimits(rules), names: await loadNames(api, list.photos.map((p) => p.uploaderAccountId)) } };
    } catch (error) {
      if (error instanceof ApiError && CLOSED.has(error.reason)) return { me, group, album: error.reason };
      // Somebody deleted the folder. The photos are still in the album.
      if (folderId && error instanceof ApiError && error.reason === "NOT_FOUND") return { me, group, album: undefined };
      throw error;
    }
  });
  if (!album) redirect(path);
  const folders = typeof album === "string" ? [] : album.folders.map(({ folderId, name, photoCount, creatorAccountId }) => ({
    folderId, name, photoCount, canChange: creatorAccountId === me.accountId || group.ownerAccountId === me.accountId,
  }));
  const open = folders.find((one) => one.folderId === folderId);
  const here = open ? { folder: open.folderId } : undefined;
  const isActive = group.status === "GROUP_STATUS_ACTIVE";

  return (
    <>
      <PageHeader title="Photos">Every photo shared in {group.name}. Only its members can see them.</PageHeader>
      {typeof album === "string" ? (
        <Card><p>{album === "FEATURE_DISABLED" ? "Photos are switched off for this group." : "The photos of this group cannot be opened in its current state."}</p></Card>
      ) : !config().storageOrigin ? (
        <Card><p>Photos are not set up on this server.</p></Card>
      ) : (
        <Columns side={(
          <>
          <Card title={open ? `Add photos to “${open.name}”` : "Add photos"}>
            {isActive ? <UploadForm key={open?.folderId} groupId={group.groupId} folderId={open?.folderId} {...album.limits} />
            : <p className="text-muted">Photos can be added while the group is active. The ones that are here stay visible.</p>}
          </Card>
          <Storage used={Number(album.storage.usedBytes) + Number(album.storage.reservedBytes)} limit={Number(album.storage.limitBytes)} />
          </>
        )}>
          {!album.names && <Notice>Names are temporarily unavailable.</Notice>}
          {memories && <Memories groupId={group.groupId} candidates={memories} now={now} />}
          <Folders groupId={group.groupId} path={path} folders={folders} chosen={open} canAdd={isActive} />
          {/* Like a chat: the newest at the bottom. Also without photos: it says that the last one was deleted. */}
          <Gallery
            key={open?.folderId} folders={folders} folderId={open?.folderId}
            older={album.nextPageToken && `${path}?${new URLSearchParams({ ...here, page: album.nextPageToken })}`} newest={pageToken && (here ? `${path}?${new URLSearchParams(here)}` : path)}
            photos={album.photos.filter((photo) => photo.caption !== GROUP_PICTURE).reverse().map((photo) => ({
              groupId: group.groupId, photoId: photo.photoId, caption: photo.caption, contentType: photo.contentType,
              uploader: album.names?.get(photo.uploaderAccountId) || "Unknown member", added: photo.createTime, isMine: photo.uploaderAccountId === me.accountId,
              byteSize: Number(photo.byteSize), width: photo.width, height: photo.height, thumbnailReady: photo.thumbnailReady,
              canDelete: photo.uploaderAccountId === me.accountId || group.ownerAccountId === me.accountId,
            }))}
          />
        </Columns>
      )}
    </>
  );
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
