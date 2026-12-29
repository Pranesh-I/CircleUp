import { GroupOval } from "@/components/group-oval";
import { unwrap } from "@/lib/api/client";
import { colourOf } from "@/lib/colours";
import { config } from "@/server/config";
import { gatewayApi } from "@/server/gateway";
import { picturesOf } from "@/server/pictures";
import { currentSession } from "@/server/session";
import { loadUnread } from "@/server/unread";

/** The colour and the half oval of the group. If they cannot be loaded, the page says why, and this only leaves them out. */
export default async function GroupLayout({ children, params }: LayoutProps<"/groups/[groupId]">) {
  const { groupId } = await params;
  const session = await currentSession();
  const api = session && gatewayApi(session.id);
  const [group, me, unread] = api ? await Promise.all([
    unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })).then((answer) => answer.group, () => undefined),
    unwrap(api.GET("/v1/me")).then(({ account }) => account?.accountId, () => undefined),
    loadUnread(api),
  ]) : [];
  if (!group) return children;
  const canManage = group.ownerAccountId === me && group.status !== "GROUP_STATUS_SUSPENDED" && group.status !== "GROUP_STATUS_CLOSED";
  return (
    <div className={`in-group colour-${colourOf(group)}`}>
      <GroupOval base={`/groups/${encodeURIComponent(group.groupId)}`} name={group.name} picture={picturesOf(group).picture} memberCount={group.memberCount} canManage={canManage} hasCalls={!!config().livekitOrigin} unread={{ count: unread?.get(group.groupId) }} />
      {children}
    </div>
  );
}
