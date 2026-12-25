import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { components } from "../../src/lib/api/schema.ts";
import { checkResponse, match, requestProblems } from "./contract.ts";
import type { FakeOidc } from "./oidc.ts";
import { Refusal, invalid } from "./refusal.ts";

type Schemas = components["schemas"];
interface Failure { status: number; reason: string; message?: string; afterCommit?: boolean }
interface Call { account: Schemas["Account"]; path: Record<string, string>; query: URLSearchParams; body: Record<string, unknown> }

const later = (ms: number) => new Date(Date.now() + ms).toISOString();

/**
 * The gateway, Identity and Group as far as the administration app uses them. Requests and responses are checked against
 * gateway/openapi/openapi.v1.json. Who may do what follows services/group-svc and services/identity-svc as read from their
 * code. This does not prove that the real services work.
 */
export class FakeGateway {
  origin = "";
  readonly requests: { username: string; operation: string; key?: string; authorization: string }[] = [];

  readonly #oidc: FakeOidc;
  readonly #accounts = new Map<string, Schemas["Account"]>();
  readonly #organizations = new Map<string, Schemas["Organization"]>();
  readonly #failures = new Map<string, Failure[]>();
  readonly #results = new Map<string, { request: string; status: number; body: unknown }>();
  readonly #lastToken = new Map<string, string>();
  #server?: http.Server;

  constructor(oidc: FakeOidc) {
    this.#oidc = oidc;
  }

  // Controls for tests. Over HTTP: POST /__test/<name> with a JSON array of arguments.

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

  /** Fail this person's next call of an operation. With afterCommit the change is made first. */
  failNext(username: string, operation: string, failure: Failure): void {
    const key = `${username} ${operation}`;
    this.#failures.set(key, [...(this.#failures.get(key) ?? []), failure]);
  }

  /** The operations this person has called, in order. */
  requestsOf(username: string): string[] {
    return this.requests.filter((r) => r.username === username).map((r) => r.operation);
  }

  /** Refuse the access token this person used last, although it has not expired. */
  rejectCurrentToken(username: string): void {
    this.#oidc.blockAccessToken(this.#lastToken.get(username)!);
  }

  // The remaining controls act on the identity provider.

  setTokenLifetime(username: string, seconds: number): void {
    this.#oidc.tokenLifetime.set(username, seconds);
  }

  failRefresh(username: string, failure: "invalid_grant" | "unavailable" | null): void {
    if (failure) this.#oidc.refreshFailure.set(username, failure);
    else this.#oidc.refreshFailure.delete(username);
  }

  async start(port = 0): Promise<this> {
    this.#server = http.createServer((request, response) => {
      const reply = (status: number, body: unknown, requestId: string) => {
        response.writeHead(status, { "content-type": "application/json", "x-request-id": requestId, "cache-control": "no-store" }).end(JSON.stringify(body));
      };
      const requestId = String(request.headers["x-request-id"] ?? randomUUID());
      this.#handle(request).then(
        ({ status, body }) => reply(status, body, requestId),
        (error: unknown) => {
          if (!(error instanceof Refusal)) console.error("fake gateway:", error);
          const { status, reason, message } = error instanceof Refusal ? error : new Refusal(500, "INTERNAL", "Internal error");
          reply(status, { error: { code: reason, reason, message, requestId } }, requestId);
        },
      );
    });
    this.#server.keepAliveTimeout = 120_000; // Longer than any pause between a test's requests.
    await new Promise<void>((resolve) => this.#server!.listen(port, "127.0.0.1", resolve));
    this.origin = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    this.#server?.closeAllConnections();
    await new Promise((resolve) => this.#server?.close(resolve));
  }

  async #handle(request: http.IncomingMessage): Promise<{ status: number; body: unknown }> {
    const url = new URL(request.url!, this.origin);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString();
    const body: unknown = text ? JSON.parse(text) : undefined;

    if (url.pathname.startsWith("/__test/")) {
      const control = (this as unknown as Record<string, (...args: unknown[]) => unknown>)[url.pathname.slice("/__test/".length)]!;
      return { status: 200, body: { result: control.apply(this, body as unknown[]) ?? null } };
    }

    const authorization = request.headers.authorization ?? "";
    const token = authorization.replace(/^Bearer /, "");
    const username = await this.#oidc.userOf(token);
    if (!username) throw new Refusal(401, "UNAUTHENTICATED", "Sign in to continue");
    this.#lastToken.set(username, token);
    const found = match(request.method!, url.pathname);
    if (!found) throw new Refusal(404, "NOT_FOUND", "No such route");
    const { operation, path } = found;
    const key = request.headers["idempotency-key"] as string | undefined;
    this.requests.push({ username, operation, key, authorization });

    const account = this.#accounts.get(username);
    if (!account) throw new Refusal(403, "ACCOUNT_NOT_REGISTERED", "Complete registration to continue");
    if (account.status !== "ACCOUNT_STATUS_ACTIVE") throw new Refusal(403, "ACCOUNT_NOT_ACTIVE", "This account is not active");
    const wrong = requestProblems(operation, url.searchParams, body);
    if (wrong) throw invalid(wrong);

    const failure = this.#failures.get(`${username} ${operation}`)?.shift();
    if (failure && !failure.afterCommit) throw new Refusal(failure.status, failure.reason, failure.message);
    const result = this.#once(key && `${username} ${operation} ${key}`, `${url.pathname} ${text}`, () => {
      const handler = this.#operations[operation];
      if (!handler) throw new Refusal(501, "NOT_IMPLEMENTED", "Not implemented");
      const content = structuredClone(handler({ account, path, query: url.searchParams, body: (body ?? {}) as Record<string, unknown> }));
      return { status: checkResponse(operation, content), body: content };
    });
    if (failure) throw new Refusal(failure.status, failure.reason, failure.message);
    return result;
  }

  /** Idempotency as docs/api-contracts.md specifies it. */
  #once(key: string | undefined, request: string, execute: () => { status: number; body: unknown }) {
    const stored = key ? this.#results.get(key) : undefined;
    if (stored && stored.request !== request) throw new Refusal(409, "IDEMPOTENCY_KEY_REUSED");
    if (stored) return stored;
    const result = execute();
    if (key) this.#results.set(key, { request, ...result });
    return result;
  }

  readonly #operations: Record<string, (call: Call) => unknown> = {
    getMyAccount: ({ account }) => ({ account }),
    listOrganizations: ({ account, query }) => {
      const mine = [...this.#organizations.values()].filter((o) => isPlatform(account) || account.organizations.some((m) => m.organizationId === o.organizationId));
      const { items, nextPageToken } = page(mine, query);
      return { organizations: items.map((o) => this.#counted(o)), nextPageToken };
    },
  };

  #counted(organization: Schemas["Organization"]): Schemas["Organization"] {
    const memberCount = [...this.#accounts.values()].filter((a) => a.organizations.some((o) => o.organizationId === organization.organizationId)).length;
    return { ...organization, memberCount };
  }
}

const isPlatform = (account: Schemas["Account"]) => account.platformRole === "PLATFORM_ROLE_ADMIN";

function page<T>(items: T[], query: URLSearchParams): { items: T[]; nextPageToken: string } {
  const start = Number(query.get("pageToken") || 0);
  const end = start + Math.min(Number(query.get("pageSize")) || 50, 100);
  return { items: items.slice(start, end), nextPageToken: end < items.length ? String(end) : "" };
}
