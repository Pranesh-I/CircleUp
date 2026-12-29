import { beforeEach, expect, it, vi } from "vitest";
import { createApiClient } from "@/lib/api/client";

let answer: Response;
let sent: string[];
const api = createApiClient({
  baseUrl: "https://api.test",
  fetch: async (request) => {
    sent.push(`${request.method} ${new URL(request.url).pathname} ${request.headers.get("Idempotency-Key")}`);
    return answer;
  },
});
const refuse = (status: number, reason: string) => Response.json({ error: { reason, message: "No" } }, { status });
const load = () => { vi.resetModules(); return import("@/auth/deletion"); };

beforeEach(() => { sent = []; answer = Response.json({}); });

it("asks for the exact word", async () => {
  const { isConfirmed } = await load();
  expect(["DELETE", " DELETE ", "delete", "", "DELETED"].map(isConfirmed)).toEqual([true, true, false, false, false]);
});

it("signs out after the account is deleted, and the sign-in page knows", async () => {
  const { deleteAccount, wasDeleted } = await load();
  const signOut = vi.fn(async () => undefined);
  expect(wasDeleted()).toBe(false);
  await deleteAccount(api, "key-1", signOut);
  expect(sent).toEqual(["DELETE /v1/me key-1"]);
  expect(signOut).toHaveBeenCalledOnce();
  expect(wasDeleted()).toBe(true);
});

it("stays signed in when it did not work", async () => {
  const { deleteAccount, wasDeleted } = await load();
  const signOut = vi.fn(async () => undefined);
  answer = refuse(503, "UNAVAILABLE");
  await expect(deleteAccount(api, "key-1", signOut)).rejects.toMatchObject({ reason: "UNAVAILABLE" });
  expect(signOut).not.toHaveBeenCalled();
  expect(wasDeleted()).toBe(false);
});

it("leaves when an earlier attempt has worked, without saying what it does not know", async () => {
  const { deleteAccount, wasDeleted } = await load();
  const signOut = vi.fn(async () => undefined);
  answer = refuse(403, "ACCOUNT_NOT_ACTIVE");
  await deleteAccount(api, "key-1", signOut);
  expect(signOut).toHaveBeenCalledOnce();
  expect(wasDeleted()).toBe(false);
});
