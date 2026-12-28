import "server-only";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { regionName, type RuleSet, type Scope } from "@/lib/rules";
import type { Admin } from "./admin";
import { administeredOrganizations } from "./organizations";

export interface RulesOf {
  scope: Scope;
  /** "everybody", "India (IN)" or an organization's name. */
  name: string;
  /** What this scope sets itself. Undefined if it sets nothing. */
  active?: Schemas["RuleRevision"];
  /** What counts, together with the wider rules. */
  inForce: RuleSet;
  /** What would count without the rules of this scope. Undefined if this administrator may not see it, and for everybody. */
  wider?: RuleSet;
  mayEdit: boolean;
  /** The other rules this administrator may look at. */
  choices: { scope: Scope; name: string }[];
}

type Query = Record<string, string | string[] | undefined>;

async function read(api: ApiClient, { kind, id }: Scope): Promise<Schemas["GetActiveRulesResponse"]> {
  return unwrap(api.GET("/v1/admin/rules/active", { params: { query: { scope: `RULE_SCOPE_${kind}`, ...(id && { scopeId: id }) } } }));
}

/** The scope in the address, or the widest one that this administrator sees. */
export function scopeIn(query: Query, admin: Admin): Scope {
  if (typeof query.organization === "string") return { kind: "ORGANIZATION", id: query.organization };
  if (typeof query.region === "string") return { kind: "REGION", id: query.region };
  return admin.isPlatform ? { kind: "GLOBAL", id: "" } : { kind: "ORGANIZATION", id: admin.organizations[0]!.organizationId };
}

export async function loadRules(api: ApiClient, admin: Admin, scope: Scope): Promise<RulesOf> {
  const [own, organizations] = await Promise.all([read(api, scope), administeredOrganizations(api, admin)]);
  const organization = organizations.find((o) => o.organizationId === scope.id);
  // Only platform administrators may read the wider rules.
  const wideScope: Scope | undefined = !admin.isPlatform || scope.kind === "GLOBAL" ? undefined
    : scope.kind === "ORGANIZATION" && organization ? { kind: "REGION", id: organization.region } : { kind: "GLOBAL", id: "" };
  const wider = wideScope && (await read(api, wideScope)).effective;
  // India: where everybody registers who came without an organization (CIRCLEUP_PUBLIC_REGION of Identity).
  const regions = admin.isPlatform ? [...new Set(["IN", ...organizations.map((o) => o.region), ...(scope.kind === "REGION" ? [scope.id] : [])])].sort() : [];
  return {
    scope,
    name: scope.kind === "GLOBAL" ? "everybody" : scope.kind === "REGION" ? regionName(scope.id) : organization?.name ?? "an organization",
    active: own.active,
    // Group does not know the region of an organization without own rules when a platform administrator asks, and then leaves out the region's rules.
    inForce: (own.active ? own.effective : wider ?? own.effective) ?? {},
    wider,
    mayEdit: scope.kind === "ORGANIZATION" ? admin.organizations.some((o) => o.organizationId === scope.id) : admin.isPlatform,
    choices: [
      ...(admin.isPlatform ? [{ scope: { kind: "GLOBAL", id: "" } as const, name: "Everybody" }] : []),
      ...regions.map((id) => ({ scope: { kind: "REGION", id } as const, name: regionName(id) })),
      // Not offered to the administrator of CircleUp, unless their page is open already.
      ...organizations.filter((o) => !admin.isPlatform || o.organizationId === scope.id).map((o) => ({ scope: { kind: "ORGANIZATION", id: o.organizationId } as const, name: o.name })),
    ],
  };
}
