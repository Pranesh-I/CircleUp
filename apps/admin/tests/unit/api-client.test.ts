import { describe, expect, it } from "vitest";
import { ActionKey, createApiClient, unwrap, withKey } from "@/lib/api/client";
import { ApiError, describeError } from "@/lib/api/errors";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "x-request-id": "req-1" } });

function client(respond: (request: Request) => Response | Promise<Response>) {
  const seen: Request[] = [];
  const api = createApiClient({ baseUrl: "http://api.test", fetch: async (request) => { seen.push(request.clone()); return respond(request); } });
  return { api, seen };
}
const failure = (call: Promise<unknown>) => call.then(() => { throw new Error("expected a failure"); }, (error: unknown) => error as ApiError);

describe("API client", () => {
  it("sends typed requests with the idempotency key", async () => {
    const { api, seen } = client(() => json({ organization: { organizationId: "g1" } }, 201));
    const data = await unwrap(api.POST("/v1/organizations", { params: { header: withKey("key-1") }, body: { name: "Trip" } }));
    expect(data.organization?.organizationId).toBe("g1");
    expect(seen[0]!.headers.get("idempotency-key")).toBe("key-1");
    expect(await seen[0]!.json()).toEqual({ name: "Trip" });
  });

  it("refuses a write without an idempotency key before sending it", async () => {
    const { api, seen } = client(() => json({}));
    await expect(api.POST("/v1/organizations", { body: { name: "Trip" } })).rejects.toThrow("Idempotency-Key");
    expect(seen).toHaveLength(0);
  });

  it("repeats array query parameters, as the gateway expects", async () => {
    const { api, seen } = client(() => json({ profiles: [] }));
    await unwrap(api.GET("/v1/profiles", { params: { query: { accountIds: ["a", "b"] } } }));
    expect(new URL(seen[0]!.url).search).toBe("?accountIds=a&accountIds=b");
  });

  it("turns the gateway's error format into an ApiError", async () => {
    const { api } = client(() => json({ error: { code: "RESOURCE_EXHAUSTED", reason: "GROUP_FULL", message: "Full", requestId: "abc" } }, 429));
    expect(await failure(unwrap(api.GET("/v1/organizations")))).toMatchObject({ status: 429, reason: "GROUP_FULL", requestId: "abc", isAmbiguous: false });
  });

  it.each([
    ["a proxy's HTML error", () => new Response("<h1>Bad gateway</h1>", { status: 502 }), 502, "UNAVAILABLE"],
    ["a success that is not JSON", () => new Response("<h1>Hi</h1>", { status: 200 }), 502, "UNAVAILABLE"],
    ["no connection", () => { throw new TypeError("fetch failed"); }, 0, "NETWORK"],
  ])("treats %s as an unclear outcome", async (_, respond, status, reason) => {
    const { api } = client(respond);
    expect(await failure(unwrap(api.GET("/v1/organizations")))).toMatchObject({ status, reason, isAmbiguous: true });
  });
});

describe("ActionKey", () => {
  const input = { name: "Trip" };

  it("repeats the key when the same action is retried after an unclear outcome", () => {
    const action = new ActionKey();
    const key = action.for(input);
    for (const error of [new ApiError(0, "NETWORK", ""), new ApiError(503, "UNAVAILABLE", ""), new ApiError(504, "DEADLINE_EXCEEDED", "")]) {
      action.settle(error);
      expect(action.for({ ...input })).toBe(key);
    }
  });

  it("uses a new key after success, after a refusal and for different input", () => {
    const action = new ActionKey();
    const keys = [action.for(input)];
    action.settle();
    keys.push(action.for(input));
    action.settle(new ApiError(422, "CONTRADICTORY_RULES", ""));
    keys.push(action.for(input));
    keys.push(action.for({ name: "Other" }));
    expect(new Set(keys).size).toBe(4);
  });

  it("makes keys the gateway accepts", () => {
    expect(new ActionKey().for(undefined)).toMatch(/^[A-Za-z0-9._-]{1,128}$/);
  });
});

describe("describeError", () => {
  it("explains known reasons and shows the API's message for new ones", () => {
    expect(describeError(new ApiError(429, "RESOURCE_EXHAUSTED", "x"))).toBe("Too many attempts. Wait a moment and try again.");
    expect(describeError(new ApiError(400, "INVALID_ARGUMENT", "Name is too long"))).toBe("Name is too long");
    expect(describeError(new ApiError(422, "SOMETHING_NEW", "Not today"))).toBe("Not today");
  });

  it("never shows internal detail for a server failure or a bug", () => {
    expect(describeError(new ApiError(500, "SOMETHING_NEW", "10.0.0.3 refused"))).not.toContain("10.0.0.3");
    expect(describeError(new Error("secret"))).not.toContain("secret");
  });
});
