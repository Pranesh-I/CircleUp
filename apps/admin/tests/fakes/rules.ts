import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import { invalid, Refusal } from "./refusal.ts";

type Schemas = components["schemas"];
type RuleSet = Schemas["RuleSet"];
type Kind = "GLOBAL" | "REGION" | "ORGANIZATION";

/** The approved defaults, as migration 0003 of services/group-svc publishes them. */
const DEFAULTS: RuleSet = {
  registrationMinimumAge: 18, joinMinimumAge: 18, groupMinimumSize: 2, groupMaximumSize: 20,
  locationEnabled: true, imagesEnabled: true, expensesEnabled: true, callsEnabled: true, eventsEnabled: true,
  acceptedImageTypes: ["IMAGE_TYPE_JPEG", "IMAGE_TYPE_PNG", "IMAGE_TYPE_WEBP"], maximumImageBytes: "10000000", groupStorageBytes: "1000000000",
  maximumCallParticipants: 8, maximumCallDurationSeconds: 3600,
};
const LOWEST: Partial<Record<keyof RuleSet, number>> = {
  registrationMinimumAge: 18, registrationMaximumAge: 18, joinMinimumAge: 18, joinMaximumAge: 18, groupMinimumSize: 2, groupMaximumSize: 2,
  maximumImageBytes: 1, groupStorageBytes: 1, maximumCallParticipants: 2, maximumCallDurationSeconds: 1,
};
const RANGES = [["registrationMinimumAge", "registrationMaximumAge"], ["joinMinimumAge", "joinMaximumAge"], ["groupMinimumSize", "groupMaximumSize"]] as const;
const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const keys = (rules: RuleSet) => Object.keys(rules) as (keyof RuleSet)[];

/** The strictest of the given rules, as rule_store.combine does it. */
export function combine(sets: RuleSet[]): RuleSet {
  const result: Record<string, unknown> = {};
  for (const name of new Set(sets.flatMap(keys))) {
    const given = sets.map((s) => s[name]).filter((v) => v !== undefined);
    if (name === "acceptedImageTypes") result[name] = (given as string[][]).reduce((a, b) => a.filter((t) => b.includes(t)));
    else if (name.endsWith("Enabled")) result[name] = given.every(Boolean);
    else {
      const best = (name.includes("Minimum") ? Math.max : Math.min)(...given.map(Number));
      result[name] = typeof given[0] === "string" ? String(best) : best;
    }
  }
  if ((result.acceptedImageTypes as string[] | undefined)?.length === 0) result.imagesEnabled = false;
  return result as RuleSet;
}

/** Group's rules, as far as rule_publishing.py and rule_store.py show them to a client. */
export class FakeRules {
  /** All versions of all scopes, oldest first. One sequence. */
  readonly #revisions: (Schemas["RuleRevision"] & { kind: Kind; region?: string })[] = [];

  constructor() {
    this.#add("GLOBAL", "", DEFAULTS, "", "Approved V1 defaults");
  }

  #add(kind: Kind, scopeId: string, rules: RuleSet, authorAccountId: string, reason: string, region?: string) {
    const revision = { kind, region, revisionId: randomUUID(), revision: String(this.#revisions.length + 1), scope: `RULE_SCOPE_${kind}` as const, scopeId, rules, reason, authorAccountId, createTime: new Date().toISOString() };
    this.#revisions.push(revision);
    return revision;
  }

  active(kind: Kind, scopeId = "") {
    return this.#revisions.findLast((r) => r.kind === kind && r.scopeId === scopeId);
  }

  static message(stored: Schemas["RuleRevision"] & { kind?: Kind; region?: string }): Schemas["RuleRevision"] {
    const revision = { ...stored };
    delete revision.kind;
    delete revision.region;
    return revision;
  }

  /** Newest first. */
  history(kind: Kind, scopeId: string): Schemas["RuleRevision"][] {
    return this.#revisions.filter((r) => r.kind === kind && r.scopeId === scopeId).reverse().map(FakeRules.message);
  }

  /** `region` is an organization's. Without it, it is only known if the organization has rules of its own. */
  effective(kind: Kind, scopeId: string, region?: string): RuleSet {
    const place = kind === "REGION" ? scopeId : region ?? (kind === "ORGANIZATION" ? this.active(kind, scopeId)?.region : undefined);
    const sets = [this.active("GLOBAL"), place ? this.active("REGION", place) : undefined, kind === "ORGANIZATION" ? this.active(kind, scopeId) : undefined];
    return combine(sets.flatMap((r) => (r ? [r.rules!] : [])));
  }

  publish(kind: Kind, scopeId: string, rules: RuleSet, { expectedRevision = "0", reason, author, region }: { expectedRevision?: string; reason: string; author: string; region?: string }) {
    for (const name of keys(rules)) {
      const lowest = LOWEST[name];
      if (lowest !== undefined && Number(rules[name]) < lowest) throw invalid(`${snake(name)} must be at least ${lowest}`);
    }
    const missing = keys(DEFAULTS).filter((name) => rules[name] === undefined);
    if (kind === "GLOBAL" && missing.length > 0) throw invalid(`The global rules must set ${missing.map(snake).join(", ")}`);
    if ((this.active(kind, scopeId)?.revision ?? "0") !== expectedRevision) throw new Refusal(409, "STALE_VERSION", "These rules were changed in the meantime");
    // Everything that can apply together with the new rules must fit.
    const latest = [...new Map(this.#revisions.map((r) => [`${r.kind} ${r.scopeId}`, r])).values()].filter((r) => !(r.kind === kind && r.scopeId === scopeId));
    const all = [...latest, { kind, scopeId, rules, region }];
    const rulesOf = (k: Kind, id: string | undefined) => all.filter((r) => r.kind === k && r.scopeId === id).map((r) => r.rules!);
    for (const one of all) {
      const sets = [...rulesOf("GLOBAL", ""), ...(one.kind === "GLOBAL" ? [] : rulesOf("REGION", one.kind === "REGION" ? one.scopeId : one.region)), ...(one.kind === "ORGANIZATION" ? [one.rules!] : [])];
      if (one.rules === rules && kind !== "GLOBAL") {
        const wider = combine(sets.slice(0, -1));
        for (const name of ["registrationMinimumAge", "joinMinimumAge"] as const) {
          if (rules[name] !== undefined && rules[name] < wider[name]!) throw new Refusal(422, "CONTRADICTORY_RULES", `${snake(name)} cannot be below the ${wider[name]} of the wider scope`);
        }
      }
      const composed = combine(sets);
      for (const [low, high] of RANGES) {
        if (composed[low] !== undefined && composed[high] !== undefined && composed[low] > composed[high]) throw new Refusal(422, "CONTRADICTORY_RULES", `Together with the other rules that apply, ${snake(low)} would be above ${snake(high)}`);
      }
    }
    return FakeRules.message(this.#add(kind, scopeId, rules, author, reason, region));
  }
}
