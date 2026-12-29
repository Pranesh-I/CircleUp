import { type ApiClient, unwrap, withKey } from "@/lib/api/client";
import type { RuleSet, Scope } from "@/lib/rules";

/** Replace all rules of a scope. Group refuses it when `expectedRevision` is not the current one. Returns the new version. */
export async function publish(api: ApiClient, key: string, { scope, rules, expectedRevision, reason }: { scope: Scope; rules: RuleSet; expectedRevision: string; reason: string }): Promise<string> {
  const { revision } = await unwrap(api.POST("/v1/admin/rules", {
    params: { header: withKey(key) },
    body: { scope: `RULE_SCOPE_${scope.kind}`, ...(scope.id && { scopeId: scope.id }), rules, expectedRevision, reason },
  }));
  return revision?.revision ?? "";
}
