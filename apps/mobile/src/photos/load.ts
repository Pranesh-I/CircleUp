import { type ApiClient, unwrap } from "@/lib/api/client";
import { type Limits, limitsOf } from "./rules";

/** Whether photos can be added now, and which. */
export async function loadLimits(api: ApiClient, groupId: string): Promise<{ isActive: boolean; limits: Limits }> {
  const inGroup = { params: { path: { groupId } } };
  const [{ group }, rules] = await Promise.all([
    unwrap(api.GET("/v1/groups/{groupId}", inGroup)),
    // Media applies the rules itself.
    unwrap(api.GET("/v1/groups/{groupId}/rules", inGroup)).then((answer) => answer.rules, () => undefined),
  ]);
  if (!group) throw new Error("the API returned no group");
  return { isActive: group.status === "GROUP_STATUS_ACTIVE", limits: limitsOf(rules) };
}
