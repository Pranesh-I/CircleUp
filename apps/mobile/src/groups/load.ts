import { api } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { rememberGroups } from "./known";

/** One's groups and the invitations that wait for an answer. */
export async function loadMine() {
  const [groups, mine] = await Promise.all([
    unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 50 } } })),
    // Sent to one of this person's verified addresses. The groups are shown even if this fails.
    unwrap(api.GET("/v1/invitations", { params: { query: { pageSize: 20 } } })).catch(() => undefined),
  ]);
  rememberGroups(groups.groups);
  return { ...groups, invitations: mine?.invitations ?? [] };
}
