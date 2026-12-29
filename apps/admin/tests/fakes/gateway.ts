import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { checkResponse, match, requestProblems } from "./contract.ts";
import type { FakeOidc } from "./oidc.ts";
import { invalid, Refusal } from "./refusal.ts";
import type { FakeStorage } from "./storage.ts";
import { World } from "./world.ts";

interface Failure { status: number; reason: string; message?: string; afterCommit?: boolean }

/** The services that have IdempotencyKeys as docs/api-contracts.md describes them do not include Group: a repeated publication is a new one. */
const NOT_REPEATABLE = new Set(["createRuleRevision"]);

/**
 * The gateway, Identity and Group as far as the administration app uses them. Requests and responses are checked against
 * gateway/openapi/openapi.v1.json. Who may do what follows services/group-svc and services/identity-svc as read from their
 * code. This does not prove that the real services work.
 */
export class FakeGateway {
  origin = "";
  readonly requests: { username: string; operation: string; key?: string; authorization: string }[] = [];

  readonly #oidc: FakeOidc;
  readonly #storage?: FakeStorage;
  readonly #worlds = new Map<string, World>();
  readonly #failures = new Map<string, Failure[]>();
  readonly #results = new Map<string, { request: string; status: number; body: unknown }>();
  readonly #lastToken = new Map<string, string>();
  #server?: http.Server;

  constructor(oidc: FakeOidc, storage?: FakeStorage) {
    this.#oidc = oidc;
    this.#storage = storage;
  }

  // Controls for tests. Over HTTP: POST /__test/<name> with a JSON array of arguments.

  /** "a.b" and "a.c" are people of the same world, "a". */
  worldOf(username: string): World {
    const name = username.split(".")[0]!;
    let world = this.#worlds.get(name);
    if (!world) this.#worlds.set(name, (world = new World(this.#storage)));
    return world;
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

    // Controls: /__test/<name> of this class, /__test/<name>/<username> of that person's world.
    if (url.pathname.startsWith("/__test/")) {
      const [name, person] = url.pathname.slice("/__test/".length).split("/");
      const target = person ? this.worldOf(person) : this;
      const control = (target as unknown as Record<string, (...args: unknown[]) => unknown>)[name!]!;
      return { status: 200, body: { result: control.apply(target, body as unknown[]) ?? null } };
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

    const world = this.worldOf(username);
    const account = world.accountOf(username);
    if (!account) throw new Refusal(403, "ACCOUNT_NOT_REGISTERED", "Complete registration to continue");
    if (account.status !== "ACCOUNT_STATUS_ACTIVE") throw new Refusal(403, "ACCOUNT_NOT_ACTIVE", "This account is not active");
    const wrong = requestProblems(operation, url.searchParams, body);
    if (wrong) throw invalid(wrong);

    // The real gateway takes a write without a key. This app must always send one, or a repeat could act twice.
    if (request.method !== "GET" && !key) throw invalid("The app sent no Idempotency-Key");

    const failure = this.#failures.get(`${username} ${operation}`)?.shift();
    if (failure && !failure.afterCommit) throw new Refusal(failure.status, failure.reason, failure.message);
    const result = this.#once(!NOT_REPEATABLE.has(operation) && key && `${username} ${operation} ${key}`, `${url.pathname} ${text}`, () => {
      const handler = world.operations[operation];
      if (!handler) throw new Refusal(501, "NOT_IMPLEMENTED", "Not implemented");
      const content = structuredClone(handler({ account, path, query: url.searchParams, body: (body ?? {}) as Record<string, unknown> }));
      return { status: checkResponse(operation, content), body: content };
    });
    if (failure) throw new Refusal(failure.status, failure.reason, failure.message);
    return result;
  }

  /** Idempotency as docs/api-contracts.md specifies it. */
  #once(key: string | false | undefined, request: string, execute: () => { status: number; body: unknown }) {
    const stored = key ? this.#results.get(key) : undefined;
    if (stored && stored.request !== request) throw new Refusal(409, "IDEMPOTENCY_KEY_REUSED");
    if (stored) return stored;
    const result = execute();
    if (key) this.#results.set(key, { request, ...result });
    return result;
  }
}
