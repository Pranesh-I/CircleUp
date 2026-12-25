import "server-only";
import { type Sharing, KnownSharing } from "@/components/sharing";
import { unwrap } from "@/lib/api/client";
import { gatewayApi } from "@/server/gateway";

/** Where this person shares now, from any device. It must never stop a page from being shown. */
export async function MySharing({ sessionId }: { sessionId: string }) {
  let sharing: Sharing[];
  try {
    const api = gatewayApi(sessionId);
    const { sessions } = await unwrap(api.GET("/v1/me/location/sessions"));
    sharing = await Promise.all(sessions.map(async ({ sessionId, groupId, expireTime }) => {
      const name = await unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })).then(({ group }) => group?.name, () => undefined);
      return { sessionId, groupId, groupName: name ?? "a group", expireTime: expireTime ?? "" };
    }));
  } catch {
    return null; // Not registered yet, or Location does not answer.
  }
  return <KnownSharing sharing={sharing} />;
}
