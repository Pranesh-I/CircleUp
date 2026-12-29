import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OidcError, type Tokens } from "@/auth/oidc";
import { Session, type TokenStore } from "@/auth/session";

const tokens = (name: string, seconds = 3600): Tokens => ({ accessToken: name, refreshToken: `${name}-refresh`, expiresAt: Date.now() + seconds * 1000 });
function memory(initial?: Tokens) {
  const store = { saved: initial, load: async () => store.saved, save: async (next: Tokens) => { store.saved = next; }, clear: async () => { store.saved = undefined; } };
  return store satisfies TokenStore & { saved?: Tokens };
}
const answer = (status: number) => new Response("{}", { status });
const gateway = vi.fn<(request: Request) => Promise<Response>>();
beforeEach(() => { vi.stubGlobal("fetch", gateway); gateway.mockReset(); });
afterEach(() => vi.unstubAllGlobals());
const bearer = (call: number) => gateway.mock.calls[call]![0].headers.get("authorization");
const write = () => new Request("http://api.test/v1/groups", { method: "POST", body: '{"name":"Trip"}' });

describe("a session on the phone", () => {
  it("comes back after a restart, and is gone after signing out", async () => {
    const store = memory(tokens("a"));
    const session = new Session(store, vi.fn());
    await session.restore();
    expect(session.state).toBe("signed-in");
    expect(await session.end()).toBe("a-refresh");
    expect([session.state, session.hasExpired, store.saved]).toEqual(["signed-out", false, undefined]);
    await expect(session.token()).rejects.toMatchObject({ reason: "SESSION_EXPIRED" });
  });

  it("asks to sign in again if the protected storage cannot be read", async () => {
    const session = new Session({ ...memory(), load: () => Promise.reject(new Error("changed")) }, vi.fn());
    await session.restore();
    expect(session.state).toBe("signed-out");
  });

  it("renews once for several requests at the same time, and keeps the new token", async () => {
    const store = memory(tokens("old", 5));
    const renew = vi.fn(async () => tokens("new"));
    const session = new Session(store, renew);
    await session.restore();
    expect(await Promise.all([session.token(), session.token(), session.token()])).toEqual(["new", "new", "new"]);
    expect(renew).toHaveBeenCalledExactlyOnceWith("old-refresh");
    expect(store.saved?.accessToken).toBe("new");
  });

  it("repeats a refused request once with a new token and the same body", async () => {
    const session = new Session(memory(tokens("old")), async () => tokens("new"));
    await session.restore();
    const bodies: string[] = [];
    gateway.mockImplementation(async (request) => { bodies.push(await request.text()); return answer(bodies.length === 1 ? 401 : 201); });
    expect((await session.fetch(write())).status).toBe(201);
    expect([bearer(0), bearer(1)]).toEqual(["Bearer old", "Bearer new"]);
    expect(bodies).toEqual(['{"name":"Trip"}', '{"name":"Trip"}']);
  });

  it("ends if the gateway refuses the new token too", async () => {
    const store = memory(tokens("old"));
    const session = new Session(store, async () => tokens("new"));
    await session.restore();
    gateway.mockImplementation(async () => answer(401));
    await expect(session.fetch(write())).rejects.toMatchObject({ reason: "SESSION_EXPIRED" });
    expect([session.state, session.hasExpired, store.saved, gateway.mock.calls.length]).toEqual(["signed-out", true, undefined, 2]);
  });

  it("stays while the sign-in service cannot be reached, and ends when it refuses", async () => {
    const renew = vi.fn().mockRejectedValueOnce(new OidcError("unavailable")).mockRejectedValueOnce(new OidcError("rejected"));
    const session = new Session(memory(tokens("old", 5)), renew);
    await session.restore();
    await expect(session.token()).rejects.toMatchObject({ reason: "UNAVAILABLE" });
    expect(session.state).toBe("signed-in");
    await expect(session.token()).rejects.toMatchObject({ reason: "SESSION_EXPIRED" });
    expect([session.state, session.hasExpired]).toEqual(["signed-out", true]);
  });

  it("does not come back when a refresh ends after signing out", async () => {
    const store = memory(tokens("old", 5));
    let finish = (_: Tokens) => {};
    const session = new Session(store, () => new Promise((resolve) => { finish = resolve; }));
    await session.restore();
    const waiting = session.token();
    await session.end();
    finish(tokens("late"));
    await expect(waiting).rejects.toMatchObject({ reason: "SESSION_EXPIRED" });
    expect([session.state, store.saved]).toEqual(["signed-out", undefined]);
  });
});
