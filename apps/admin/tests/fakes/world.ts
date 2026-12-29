import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import { invalid, Refusal } from "./refusal.ts";
import { FakeRules } from "./rules.ts";
import type { FakeStorage } from "./storage.ts";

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
  readonly #invitations: { value: Schemas["OrganizationInvitation"]; address: string }[] = [];
  /** Newest first. */
  readonly #audit: { value: Schemas["AuditEntry"]; organizationIds: string[] }[] = [];

  readonly #reports: Schemas["Report"][] = [];
  readonly #photos = new Map<string, Schemas["Photo"]>();
  readonly #storage?: FakeStorage;
  #linkSeconds = 60;

  constructor(storage?: FakeStorage) {
    this.#storage = storage;
  }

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

  setGroupStatus(groupId: string, status: Schemas["GroupStatus"]): void {
    this.#groups.get(groupId)!.value.status = status;
  }

  groupOf(groupId: string): Schemas["Group"] {
    return this.#groups.get(groupId)!.value;
  }

  /** The person with this invitation answered it, or it expired. */
  setInvitationStatus(address: string, status: "ACCEPTED" | "DECLINED" | "EXPIRED"): void {
    this.#invitations.findLast((i) => i.address === address)!.value.status = `ORGANIZATION_INVITATION_STATUS_${status}`;
  }

  /** Every audit entry, newest first. */
  auditLog(): Schemas["AuditEntry"][] {
    return this.#audit.map((e) => e.value);
  }

  /** Create a group of these people. The first is the owner. */
  addGroup(name: string, usernames: string[], organizationId = ""): string {
    const groupId = randomUUID();
    const members = usernames.map((username, i) => ({ accountId: this.#accounts.get(username)!.accountId, role: i ? "MEMBER_ROLE_MEMBER" as const : "MEMBER_ROLE_OWNER" as const, joinTime: later(0), online: false }));
    this.#groups.set(groupId, {
      members,
      value: {
        groupId, name, description: "", status: "GROUP_STATUS_ACTIVE", region: this.#organizations.get(organizationId)?.region ?? "IN", organizationId,
        ownerAccountId: members[0]!.accountId, memberCount: members.length, createTime: later(0), version: "1", colour: "GROUP_COLOUR_UNSPECIFIED", picturePhotoId: "", bannerPhotoId: "",
      },
    });
    return groupId;
  }

  /** Somebody reports something of a group. A reported photo comes into being with its report. */
  addReport(username: string, groupId: string, subject: "ACCOUNT" | "GROUP" | "PHOTO" | "EVENT", { subject: other, category = "OTHER", details = "" }: { subject?: string; category?: string; details?: string } = {}): string {
    const subjectId = subject === "ACCOUNT" ? this.#accounts.get(other!)!.accountId : subject === "GROUP" ? groupId : randomUUID();
    if (subject === "PHOTO") {
      this.#storage?.objects.set(`photos/${subjectId}`, { bytes: PICTURE, type: "image/png" });
      this.#photos.set(subjectId, {
        photoId: subjectId, groupId, uploaderAccountId: this.#groups.get(groupId)!.value.ownerAccountId, status: "PHOTO_STATUS_READY", contentType: "image/png", byteSize: String(PICTURE.length),
        width: 1, height: 1, thumbnailReady: true, caption: "At the lake", folderId: "", createTime: later(0),
      });
    }
    const reportId = randomUUID();
    this.#reports.unshift({
      reportId, subject: `REPORT_SUBJECT_${subject}`, subjectId, groupId, reporterAccountId: this.#accounts.get(username)!.accountId, details, status: "REPORT_STATUS_OPEN", resolution: "",
      category: `REPORT_CATEGORY_${category}` as Schemas["ReportCategory"], createTime: later(0),
    });
    return reportId;
  }

  reportOf(reportId: string): Schemas["Report"] {
    return this.#reports.find((r) => r.reportId === reportId)!;
  }

  /** Another administrator closes it. */
  closeReport(reportId: string): void {
    Object.assign(this.reportOf(reportId), { status: "REPORT_STATUS_DISMISSED", resolution: "Closed elsewhere", resolveTime: later(0) });
  }

  /** How long the links to photos work from now on. */
  setLinkSeconds(seconds: number): void {
    this.#linkSeconds = seconds;
  }

  photoExists(reportId: string): boolean {
    return this.#photos.has(this.reportOf(reportId).subjectId);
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
    adminListAccounts: ({ account, query }) => {
      this.#requireAccountAdmin(account);
      const [organizationId, status, text] = [query.get("organizationId"), query.get("status"), query.get("query")];
      const mine = administered(account).map((o) => o.organizationId);
      if (organizationId && !isPlatform(account) && !mine.includes(organizationId)) throw notFound("Organization");
      const scope = organizationId ? [organizationId] : isPlatform(account) ? undefined : mine;
      const wanted = text === null ? undefined : label(text, "query").toLowerCase();
      const { items, nextPageToken } = page([...this.#accounts.values()].filter((a) => (!scope || a.organizations.some((o) => scope.includes(o.organizationId))) && (!status || a.status === status)
        && (!wanted || a.displayName.toLowerCase().includes(wanted) || (isPlatform(account) && a.contacts.some((c) => c.verified && c.address === wanted)))), query);
      return { accounts: items.map((a) => limited(account, a)), nextPageToken };
    },
    suspendAccount: (call) => ({ account: this.#setAccountStatus(call, true) }),
    reinstateAccount: (call) => ({ account: this.#setAccountStatus(call, false) }),
    adminListGroups: ({ account, query }) => {
      requireAdmin(account);
      const [organizationId, status, text] = [query.get("organizationId"), query.get("status"), query.get("query")?.trim().toLowerCase()];
      const mine = administered(account).map((o) => o.organizationId);
      if (organizationId && !isPlatform(account) && !mine.includes(organizationId)) throw outside();
      const scope = organizationId ? [organizationId] : isPlatform(account) ? undefined : mine;
      const { items, nextPageToken } = page([...this.#groups.values()].map((g) => g.value).reverse()
        .filter((g) => (!scope || scope.includes(g.organizationId)) && (!status || g.status === status) && (!text || g.name.toLowerCase().includes(text))), query);
      return { groups: items, nextPageToken };
    },
    suspendGroup: (call) => ({ group: this.#setGroupSuspended(call, true) }),
    reinstateGroup: (call) => ({ group: this.#setGroupSuspended(call, false) }),
    listReports: ({ account, query }) => {
      requireAdmin(account);
      const [organizationId, status] = [query.get("organizationId"), query.get("status")];
      if (organizationId && !handles(account, organizationId)) throw outside();
      const { items, nextPageToken } = page(this.#reports.filter((r) => {
        const from = this.#groups.get(r.groupId)!.value.organizationId;
        return (organizationId ? from === organizationId : handles(account, from)) && (!status || r.status === status);
      }), query);
      return { reports: items, nextPageToken };
    },
    getReport: (call) => ({ report: this.#handledReport(call).report }),
    startReportReview: (call) => {
      const { report } = this.#handledReport(call, true);
      report.status = "REPORT_STATUS_REVIEWING";
      return { report };
    },
    resolveReport: (call) => {
      const { status, resolution } = call.body as Schemas["ResolveReportBody"];
      if (status !== "REPORT_STATUS_RESOLVED" && status !== "REPORT_STATUS_DISMISSED") throw invalid("status must be RESOLVED or DISMISSED");
      const text = cleanReason(resolution, "resolution");
      const { report, organizationIds } = this.#handledReport(call, true);
      Object.assign(report, { status, resolution: text, resolveTime: later(0) });
      this.#record(call.account, "REPORT_RESOLVED", report.reportId, text, organizationIds, report.subject === "REPORT_SUBJECT_PHOTO" ? { reportId: report.reportId } : {});
      return { report };
    },
    viewReportedPhoto: (call) => {
      const { report, organizationIds } = this.#handledReport(call, true, true);
      const photo = this.#photos.get(report.subjectId);
      if (!photo) throw notFound("Photo");
      this.#record(call.account, "REPORTED_PHOTO_VIEWED", photo.photoId, "", organizationIds, { reportId: report.reportId });
      return { photo, download: this.#storage!.sign(`photos/${photo.photoId}`, this.#linkSeconds) };
    },
    deleteReportedPhoto: (call) => {
      const reason = cleanReason(call.body.reason as string);
      const { report, organizationIds } = this.#handledReport(call, true, true);
      if (this.#photos.delete(report.subjectId)) {
        this.#storage?.objects.delete(`photos/${report.subjectId}`);
        this.#record(call.account, "REPORTED_PHOTO_DELETED", report.subjectId, reason, organizationIds, { reportId: report.reportId });
      }
      return {};
    },
    createOrganization: ({ account, body }) => {
      if (!isPlatform(account)) throw new Refusal(403, "PERMISSION_DENIED", "Only platform administrators can do this");
      const name = label(body.name, "name");
      if (!/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(String(body.region))) throw invalid("The region must be a code such as IN or IN-KA");
      return { organization: this.#counted(this.#organizations.get(this.addOrganization(name, String(body.region)))!) };
    },
    getOrganization: ({ account, path }) => ({ organization: this.#counted(this.#openOrganization(account, path.organizationId!)) }),
    updateOrganization: ({ account, path, body }) => {
      const organization = this.#openOrganization(account, path.organizationId!, "both");
      if (body.name !== undefined) organization.name = label(body.name, "name");
      return { organization: this.#counted(organization) };
    },
    listOrganizationMembers: ({ account, path, query }) => {
      const { organizationId } = this.#openOrganization(account, path.organizationId!, "both");
      const { items, nextPageToken } = page([...this.#accounts.values()].filter((a) => a.status !== "ACCOUNT_STATUS_DELETED" && roleIn(a, organizationId)), query);
      return { members: items.map((a) => memberOf(a, organizationId)), nextPageToken };
    },
    setOrganizationMemberRole: ({ account, path, body }) => {
      const { organizationId } = this.#openOrganization(account, path.organizationId!, "both");
      const { role, reason } = body as Schemas["SetOrganizationMemberRoleBody"];
      const isOutside = roleIn(account, organizationId) !== "ORGANIZATION_ROLE_ADMIN";
      if (isOutside && role !== "ORGANIZATION_ROLE_ADMIN") throw new Refusal(403, "PERMISSION_DENIED", "A platform administrator can only appoint an administrator");
      const why = isOutside ? label(reason, "reason", 500) : "";
      const member = this.#memberIn(organizationId, path.accountId!);
      const membership = member.organizations.find((o) => o.organizationId === organizationId)!;
      if (membership.role !== role) {
        if (role === "ORGANIZATION_ROLE_ADMIN") {
          if (member.status !== "ACCOUNT_STATUS_ACTIVE") throw new Refusal(422, "ACCOUNT_NOT_ACTIVE", "An administrator needs an active account");
          if (isOutside) this.#record(account, "ORGANIZATION_ADMIN_APPOINTED", member.accountId, why, [organizationId]);
        } else this.#keepAnAdministrator(organizationId, member);
        membership.role = role!;
      }
      return { member: memberOf(member, organizationId) };
    },
    removeOrganizationMember: ({ account, path }) => {
      const { organizationId } = this.#openOrganization(account, path.organizationId!, "own");
      const member = this.#memberIn(organizationId, path.accountId!);
      if (roleIn(member, organizationId) === "ORGANIZATION_ROLE_ADMIN") this.#keepAnAdministrator(organizationId, member);
      member.organizations = member.organizations.filter((o) => o.organizationId !== organizationId);
      this.#record(account, "ORGANIZATION_MEMBER_REMOVED", member.accountId, "", [organizationId]);
      return {};
    },
    createOrganizationInvitation: ({ account, path, body }) => {
      const { organizationId, name } = this.#openOrganization(account, path.organizationId!, "both");
      const { kind, address: text } = body as Schemas["CreateOrganizationInvitationBody"];
      const address = kind === "CONTACT_KIND_EMAIL" ? text!.trim().toLowerCase() : text!.trim();
      if (!(kind === "CONTACT_KIND_EMAIL" ? /^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/ : /^\+[1-9][0-9]{7,14}$/).test(address)) throw invalid("The address must be an email address, or a phone number such as +911234567890");
      for (const earlier of this.#invitations) {
        if (earlier.address === address && earlier.value.organizationId === organizationId && earlier.value.status === INVITED) earlier.value.status = "ORGANIZATION_INVITATION_STATUS_REVOKED";
      }
      const value = {
        invitationId: randomUUID(), organizationId, organizationName: name, expireTime: later(7 * 86_400_000), status: INVITED,
        addressHint: kind === "CONTACT_KIND_EMAIL" ? `${address[0]}***@${address.split("@")[1]}` : `${address.slice(0, 3)}***${address.slice(-2)}`,
      } as const;
      this.#invitations.push({ address, value: { ...value } });
      return { invitationId: value.invitationId, expireTime: value.expireTime };
    },
    listOrganizationInvitations: ({ account, path, query }) => {
      const { organizationId } = this.#openOrganization(account, path.organizationId!, "own");
      const status = query.get("status");
      const { items, nextPageToken } = page(this.#invitations.map((i) => i.value).filter((i) => i.organizationId === organizationId && (!status || i.status === status)), query);
      return { invitations: items, nextPageToken };
    },
    revokeOrganizationInvitation: ({ account, path }) => {
      const { organizationId } = this.#openOrganization(account, path.organizationId!, "own");
      const invitation = this.#invitations.find((i) => i.value.invitationId === path.invitationId && i.value.organizationId === organizationId)?.value;
      if (!invitation) throw notFound("Invitation");
      if (invitation.status !== INVITED && invitation.status !== "ORGANIZATION_INVITATION_STATUS_REVOKED") throw new Refusal(422, "INVITATION_INVALID", "This invitation was already answered");
      invitation.status = "ORGANIZATION_INVITATION_STATUS_REVOKED";
      return {};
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

  /** The report, if it is theirs to handle. Outside their scope it looks like an unknown one. */
  #handledReport({ account, path }: Call, mustBeOpen = false, mustBePhoto = false) {
    requireAdmin(account);
    const report = this.#reports.find((r) => r.reportId === path.reportId);
    const organizationId = report && this.#groups.get(report.groupId)!.value.organizationId;
    if (!report || organizationId === undefined || !handles(account, organizationId) || (mustBePhoto && report.subject !== "REPORT_SUBJECT_PHOTO")) throw outside();
    if (mustBeOpen && report.status !== "REPORT_STATUS_OPEN" && report.status !== "REPORT_STATUS_REVIEWING") throw new Refusal(422, "REPORT_NOT_OPEN", "The report is closed");
    return { report, organizationIds: organizationId ? [organizationId] : [] };
  }

  #managedGroup(account: Account, groupId: string) {
    requireAdmin(account);
    const group = this.#groups.get(groupId);
    if (!group || !(isPlatform(account) || administered(account).some((o) => o.organizationId === group.value.organizationId))) throw outside();
    return group;
  }

  #setAccountStatus({ account, path, body }: Call, isSuspended: boolean): Account {
    if (!isPlatform(account)) throw new Refusal(403, "PERMISSION_DENIED", "Only platform administrators can do this");
    const reason = label(body.reason, "reason", 500);
    const other = [...this.#accounts.values()].find((a) => a.accountId === path.accountId);
    if (!other) throw notFound("Account");
    if (other === account) throw invalid("You cannot change the status of your own account");
    if (other.status === "ACCOUNT_STATUS_DELETED") throw new Refusal(422, "ACCOUNT_NOT_ACTIVE", "This account was deleted");
    const status = isSuspended ? "ACCOUNT_STATUS_SUSPENDED" : "ACCOUNT_STATUS_ACTIVE";
    if (other.status !== status) this.#record(account, isSuspended ? "ACCOUNT_SUSPENDED" : "ACCOUNT_REINSTATED", other.accountId, reason, other.organizations.map((o) => o.organizationId));
    other.status = status;
    return other;
  }

  #setGroupSuspended({ account, path, body }: Call, isSuspended: boolean): Schemas["Group"] {
    const reason = cleanReason(body.reason as string);
    const { value } = this.#managedGroup(account, path.groupId!);
    if (value.status === "GROUP_STATUS_CLOSED") throw new Refusal(422, "GROUP_NOT_ACTIVE", "The group's current state does not allow this");
    if ((value.status === "GROUP_STATUS_SUSPENDED") !== isSuspended) {
      this.#record(account, isSuspended ? "GROUP_SUSPENDED" : "GROUP_REINSTATED", value.groupId, reason, value.organizationId ? [value.organizationId] : []);
      value.status = isSuspended ? "GROUP_STATUS_SUSPENDED" : "GROUP_STATUS_ACTIVE";
    }
    return value;
  }

  /** Who may administer it: "both" is its own administrators and the platform's. Without it, every member may see it. */
  #openOrganization(account: Account, organizationId: string, admins?: "both" | "own"): Schemas["Organization"] {
    const organization = this.#organizations.get(organizationId);
    const role = roleIn(account, organizationId);
    if (!organization || !(role || isPlatform(account))) throw notFound("Organization");
    if (admins && role !== "ORGANIZATION_ROLE_ADMIN" && !(admins === "both" && isPlatform(account))) throw new Refusal(403, "PERMISSION_DENIED", "Only administrators of this organization can do this");
    return organization;
  }

  #memberIn(organizationId: string, accountId: string): Account {
    const member = [...this.#accounts.values()].find((a) => a.accountId === accountId && roleIn(a, organizationId));
    if (!member) throw new Refusal(404, "NOT_FOUND", "This organization has no such member");
    return member;
  }

  #keepAnAdministrator(organizationId: string, leaving: Account): void {
    const others = [...this.#accounts.values()].filter((a) => a !== leaving && a.status === "ACCOUNT_STATUS_ACTIVE" && roleIn(a, organizationId) === "ORGANIZATION_ROLE_ADMIN");
    if (others.length === 0) throw new Refusal(422, "LAST_ORGANIZATION_ADMIN", "Appoint another administrator first");
  }

  #requireAccountAdmin(admin: Account): void {
    if (!isPlatform(admin) && administered(admin).length === 0) throw new Refusal(403, "PERMISSION_DENIED", "Only administrators can do this");
  }

  #seesAccount(admin: Account, other: Account): boolean {
    this.#requireAccountAdmin(admin);
    return isPlatform(admin) || other.organizations.some((o) => administered(admin).some((mine) => mine.organizationId === o.organizationId));
  }
}

const isPlatform = (account: Account) => account.platformRole === "PLATFORM_ROLE_ADMIN";
/** Whose reports these are to handle: an organization's administrators, or the platform's for groups of none. */
const handles = (account: Account, organizationId: string) => (organizationId ? administered(account).some((o) => o.organizationId === organizationId) : isPlatform(account));
/** One green pixel. */
const PICTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==", "base64");
const INVITED = "ORGANIZATION_INVITATION_STATUS_PENDING";
const roleIn = (account: Account, organizationId: string) => account.organizations.find((o) => o.organizationId === organizationId)?.role;
const memberOf = (account: Account, organizationId: string): Schemas["OrganizationMember"] => ({
  profile: { accountId: account.accountId, displayName: account.displayName, avatarUrl: account.avatarUrl }, role: roleIn(account, organizationId)!, joinTime: account.createTime,
});
/** Identity's rule for names, searches and reasons. */
function label(value: unknown, what: string, limit = 100): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > limit || /\p{Cc}/u.test(text)) throw invalid(`The ${what} must have 1 to ${limit} characters`);
  return text;
}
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
