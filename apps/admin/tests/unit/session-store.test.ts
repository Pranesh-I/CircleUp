import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemorySessionStore } from "@/server/session-store";

const tokens = { accessToken: "a", refreshToken: "r", expiresAt: 0 };

describe("MemorySessionStore", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("gives every session its own unguessable ID and CSRF token", async () => {
    const store = new MemorySessionStore({ idleMs: 1000, maxMs: 1000 });
    const [a, b] = [await store.create(tokens), await store.create(tokens)];
    expect(new Set([a.id, b.id, a.csrfToken, b.csrfToken]).size).toBe(4);
    expect(Buffer.from(a.id, "base64url")).toHaveLength(32);
  });

  it("ends an idle session, and an active one at its maximum age", async () => {
    const store = new MemorySessionStore({ idleMs: 1000, maxMs: 2500 });
    const idle = await store.create(tokens);
    const active = await store.create(tokens);
    vi.advanceTimersByTime(900);
    expect(await store.get(active.id)).toBeDefined();
    vi.advanceTimersByTime(900);
    expect(await store.get(idle.id)).toBeUndefined();
    expect(await store.get(active.id)).toBeDefined();
    vi.advanceTimersByTime(900);
    expect(await store.get(active.id)).toBeUndefined();
  });

  it("does not bring a deleted session back when its tokens arrive late", async () => {
    const store = new MemorySessionStore({ idleMs: 1000, maxMs: 1000 });
    const { id } = await store.create(tokens);
    expect(await store.setTokens(id, { ...tokens, accessToken: "b" })).toBe(true);
    expect((await store.get(id))?.tokens.accessToken).toBe("b");
    await store.delete(id);
    expect(await store.setTokens(id, tokens)).toBe(false);
    expect(await store.get(id)).toBeUndefined();
  });

  it("drops the least recently used session when full", async () => {
    const store = new MemorySessionStore({ idleMs: 1000, maxMs: 1000, capacity: 2 });
    const [a, b] = [await store.create(tokens), await store.create(tokens)];
    await store.get(a.id);
    await store.create(tokens);
    expect(await store.get(a.id)).toBeDefined();
    expect(await store.get(b.id)).toBeUndefined();
  });
});
