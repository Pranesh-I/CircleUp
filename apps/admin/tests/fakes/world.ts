import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import { invalid, Refusal } from "./refusal.ts";
import { FakeRules } from "./rules.ts";

type Schemas = components["schemas"];
type Account = Schemas["Account"];
export interface Call { account: Account; path: Record<string, string>; query: URLSearchParams; body: Record<string, unknown> }

const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const notFound = (what: string) => new Refusal(404, "NOT_FOUND", `${what} not found`);
/** The same for a missing role, somebody else's scope and one that does not exist, as Group answers. */
const outside = () => new Refusal(403, "PERMISSION_DENIED", "This is outside your administrator scope");

/**
 * One CircleUp of its own: people, organizations and rules. Rules for everybody really are for everybody, so each test has its
 * own world, and tests can run at the same time. The public methods are controls for tests.
 */
export class World {
  readonly #accounts = new Map<string, Account>();
  readonly #organizations = new Map<string, Schemas["Organization"]>();
  readonly #rules = new FakeRules();
  readonly #groups = new Map<string, { value: Schemas["Group"]; members: Schemas["Member"][] }>();
  /** Newest first. */
  readonly #audit: { value: Schemas["AuditEntry"]; organizationIds: string[] }[] = [];

  accountOf(username: string): Account | undefined {
    return this.#accounts.get(username);
  }

  /** Create an account, as if this person had registered in the member app. */
  register(username: string, displayName = username): string {
    const accountId = randomUUID();
    this.#accounts.set(username, {
      accountId, displayName, avatarUrl: "", status: "ACCOUNT_STATUS_ACTIVE", platformRole: "PLATFORM_ROLE_NONE", ageAssurance: "AGE_ASSURANCE_SELF_DECLARED",
      contacts: [{ contactId: randomUUID(), kind: "CONTACT_KIND_EMAIL", address: `${username}@example.com`, verified: true }], organizations: [], createTime: later(0),
    });
    return accountId;
  }

  setPlatformAdmin(username: string, isAdmin = true): void {
    this.#accounts.get(username)!.platformRole = isAdmin ? "PLATFORM_ROLE_ADMIN" : "PLATFORM_ROLE_NONE";
  }

  setAccountStatus(username: string, status: Schemas["AccountStatus"]): void {
    this.#accounts.get(username)!.status = status;
  }

  addOrganization(name: string, region = "IN"): string {
    const organizationId = randomUUID();
    this.#organizations.set(organizationId, { organizationId, name, region, memberCount: 0, createTime: later(0) });
    return organizationId;
  }

  /** Add somebody to an organization, or change their role. Null: they leave. */
  setRole(organizationId: string, username: string, role: "ADMIN" | "MEMBER" | null): void {
    const account = this.#accounts.get(username)!;
    account.organizations = account.organizations.filter((o) => o.organizationId !== organizationId);
    if (role) account.organizations.push({ organizationId, role: `ORGANIZATION_ROLE_${role}`, region: this.#organizations.get(organizationId)!.region });
  }

  /** Create a group of these people. The first is the owner. */
  addGroup(name: string, usernames: string[], organizationId = ""): string {
    const groupId = randomUUID();
    const members = usernames.map((username, i) => ({ accountId: this.#accounts.get(username)!.accountId, role: i ? "MEMBER_ROLE_MEMBER" as const : "MEMBER_ROLE_OWNER" as const, joinTime: later(0) }));
    this.#groups.set(groupId, {
      members,
      value: {
        groupId, name, description: "", status: "GROUP_STATUS_ACTIVE", region: this.#organizations.get(organizationId)?.region ?? "IN", organizationId,
        ownerAccountId: members[0]!.accountId, memberCount: members.length, createTime: later(0), version: "1",
      },
    });
    return groupId;
  }

  /** Write an entry, as if another service had sent it. */
  addAudit(username: string, operation: string, targetId: string, fields: { reason?: string; reportId?: string; groupId?: string; organizationId?: string } = {}): void {
    const { organizationId, ...rest } = fields;
    this.#record(this.#accounts.get(username)!, operation, targetId, rest.reason ?? "", organizationId ? [organizationId] : [], rest);
  }

  #record(actor: Account, operation: string, targetId: string, reason: string, organizationIds: string[], more: { reportId?: string; groupId?: string } = {}): void {
    this.#audit.unshift({
      organizationIds,
      value: { entryId: randomUUID(), actorAccountId: actor.accountId, operation: `AUDIT_OPERATION_${operation}` as Schemas["AuditOperation"], targetId, createTime: later(0), producer: "group-svc", reportId: "", groupId: "", ...more, reason },
    });
  }

  /** Change some rules of a scope, as if this person had published them elsewhere. Null: no longer set. */
  publishRules(username: string, kind: "GLOBAL" | "REGION" | "ORGANIZATION", scopeId: string, changes: Record<string, unknown>, reason = "Changed elsewhere"): string {
    const active = this.#rules.active(kind, scopeId);
    const rules = Object.fromEntries(Object.entries({ ...active?.rules, ...changes }).filter(([, value]) => value !== null));
    return this.#rules.publish(kind, scopeId, rules, { expectedRevision: active?.revision, reason, author: this.#accounts.get(username)!.accountId, region: this.#organizations.get(scopeId)?.region }).revision;
  }

  /** The rules that this scope sets itself. */
  rulesOf(kind: "GLOBAL" | "REGION" | "ORGANIZATION", scopeId = ""): Schemas["RuleRevision"] | null {
    const active = this.#rules.active(kind, scopeId);
    return active ? FakeRules.message(active) : null;
  }

  readonly operations: Record<string, (call: Call) => unknown> = {
    getMyAccount: ({ account }) => ({ account }),
    listOrganizations: ({ account, query }) => {
      const mine = [...this.#organizations.values()].filter((o) => isPlatform(account) || account.organizations.some((m) => m.organizationId === o.organizationId));
      const { items, nextPageToken } = page(mine, query);
      return { organizations: items.map((o) => this.#counted(o)), nextPageToken };
    },
    adminGetAccount: ({ account, path }) => {
      const found = [...this.#accounts.values()].find((a) => a.accountId === path.accountId);
      if (!found || !this.#seesAccount(account, found)) throw notFound("Account");
      return { account: limited(account, found) };
    },
    getActiveRules: ({ account, query }) => {
      const { kind, scopeId } = scopeOf(query.get("scope"), query.get("scopeId") ?? "");
      if (!isPlatform(account)) requireEdit(account, kind, scopeId);
      const active = this.#rules.active(kind, scopeId);
      const region = administered(account).find((o) => o.organizationId === scopeId)?.region;
      return { ...(active && { active: FakeRules.message(active) }), effective: this.#rules.effective(kind, scopeId, region) };
    },
    listRuleRevisions: ({ account, query }) => {
      const { kind, scopeId } = scopeOf(query.get("scope"), query.get("scopeId") ?? "");
      if (!isPlatform(account)) requireEdit(account, kind, scopeId);
      const { items, nextPageToken } = page(this.#rules.history(kind, scopeId), query);
      return { revisions: items, nextPageToken };
    },
    listAuditEntries: ({ account, query }) => {
      requireAdmin(account);
      const [organizationId, targetId] = [query.get("organizationId"), query.get("targetId")];
      const mine = administered(account).map((o) => o.organizationId);
      if (organizationId && !isPlatform(account) && !mine.includes(organizationId)) throw outside();
      const scope = organizationId ? [organizationId] : isPlatform(account) ? undefined : mine;
      const { items, nextPageToken } = page(this.#audit.filter((e) => (!scope || e.organizationIds.some((o) => scope.includes(o))) && (!targetId || e.value.targetId === targetId)), query);
      return { entries: items.map((e) => e.value), nextPageToken };
    },
    adminGetGroup: ({ account, path }) => {
      const { value, members } = this.#managedGroup(account, path.groupId!);
      return { group: value, members };
    },
    createRuleRevision: ({ account, body }) => {
      const { scope, scopeId: id, rules, expectedRevision, reason } = body as Schemas["CreateRuleRevisionBody"];
      const { kind, scopeId } = scopeOf(scope ?? null, id ?? "");
      const why = cleanReason(reason);
      requireEdit(account, kind, scopeId);
      const region = administered(account).find((o) => o.organizationId === scopeId)?.region;
      const revision = this.#rules.publish(kind, scopeId, rules ?? {}, { expectedRevision, reason: why, author: account.accountId, region });
      this.#record(account, "RULES_PUBLISHED", revision.revisionId, why, kind === "ORGANIZATION" ? [scopeId] : []);
      return { revision, effective: this.#rules.effective(kind, scopeId, region) };
    },
  };

  #counted(organization: Schemas["Organization"]): Schemas["Organization"] {
    const memberCount = [...this.#accounts.values()].filter((a) => a.organizations.some((o) => o.organizationId === organization.organizationId)).length;
    return { ...organization, memberCount };
  }

  #managedGroup(account: Account, groupId: string) {
    requireAdmin(account);
    const group = this.#groups.get(groupId);
    if (!group || !(isPlatform(account) || administered(account).some((o) => o.organizationId === group.value.organizationId))) throw outside();
    return group;
  }

  #seesAccount(admin: Account, other: Account): boolean {
    if (!isPlatform(admin) && administered(admin).length === 0) throw new Refusal(403, "PERMISSION_DENIED", "Only administrators can do this");
    return isPlatform(admin) || other.organizations.some((o) => administered(admin).some((mine) => mine.organizationId === o.organizationId));
  }
}

const isPlatform = (account: Account) => account.platformRole === "PLATFORM_ROLE_ADMIN";
const administered = (account: Account) => account.organizations.filter((o) => o.role === "ORGANIZATION_ROLE_ADMIN");

function requireAdmin(account: Account): void {
  if (!isPlatform(account) && administered(account).length === 0) throw outside();
}

/** What this administrator may see of an account. An organization's administrator sees no contacts and no other memberships. */
function limited(admin: Account, account: Account): Account {
  if (isPlatform(admin)) return account;
  const mine = new Set(administered(admin).map((o) => o.organizationId));
  return { ...account, contacts: [], platformRole: "PLATFORM_ROLE_UNSPECIFIED", organizations: account.organizations.filter((o) => mine.has(o.organizationId)) };
}

function scopeOf(scope: string | null, scopeId: string): { kind: "GLOBAL" | "REGION" | "ORGANIZATION"; scopeId: string } {
  const kind = scope?.replace("RULE_SCOPE_", "");
  if (kind !== "GLOBAL" && kind !== "REGION" && kind !== "ORGANIZATION") throw invalid("scope is required");
  if (kind === "GLOBAL" && scopeId) throw invalid("The global scope has no scope_id");
  if (kind === "REGION" && !/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(scopeId)) throw invalid("scope_id must be a region code such as IN or IN-KA");
  if (kind === "ORGANIZATION" && !scopeId) throw invalid("scope_id must be an organization");
  return { kind, scopeId };
}

/** Rules for everybody and for regions belong to platform administrators, an organization's to its own administrators. */
function requireEdit(account: Account, kind: string, scopeId: string): void {
  if (!(kind === "ORGANIZATION" ? administered(account).some((o) => o.organizationId === scopeId) : isPlatform(account))) throw outside();
}

function cleanReason(text: string | undefined, what = "reason"): string {
  const clean = (text ?? "").trim();
  if (clean.length < 1 || clean.length > 500 || /\p{Cc}/u.test(clean)) throw invalid(`${what} must be 1 to 500 printable characters`);
  return clean;
}

function page<T>(items: T[], query: URLSearchParams): { items: T[]; nextPageToken: string } {
  const start = Number(query.get("pageToken") || 0);
  const end = start + Math.min(Number(query.get("pageSize")) || 50, 100);
  return { items: items.slice(start, end), nextPageToken: end < items.length ? String(end) : "" };
}
