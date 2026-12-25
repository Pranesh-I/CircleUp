import "server-only";
import { GroupNavigation, type MyGroup } from "@/components/navigation";
import { unwrap } from "@/lib/api/client";
import { gatewayApi } from "@/server/gateway";

/** The groups for the sidebar. It must never stop a page from being shown. */
export async function MyGroups({ sessionId }: { sessionId: string }) {
  let groups: MyGroup[] | undefined;
  try {
    const list = await unwrap(gatewayApi(sessionId).GET("/v1/groups", { params: { query: { pageSize: 20 } } }));
    groups = list.groups.map(({ groupId, name }) => ({ groupId, name }));
  } catch {
    // Not registered yet, or Group does not answer. The group's pages can still be reached.
  }
  return <GroupNavigation groups={groups} />;
}
