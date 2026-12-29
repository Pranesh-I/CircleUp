import { expect, it, vi } from "vitest";
import { createApiClient } from "@/lib/api/client";

const sent: Request[] = [];
vi.mock("expo-notifications", () => ({ setNotificationHandler: () => undefined }));
vi.mock("@/calls/native", () => ({ nativeCalls: null }));
vi.mock("expo-secure-store", () => ({}));
vi.mock("@/auth", () => ({
  api: createApiClient({
    baseUrl: "http://gateway.test",
    fetch: async (request: Request) => {
      sent.push(request);
      return Response.json(request.method === "POST" ? { deviceId: "d1" } : {}, { status: request.method === "POST" ? 201 : 200 });
    },
  }),
}));

// Through the real client: it refuses a write without an idempotency key.
it("registers and removes this phone at the gateway", async () => {
  const { ports } = await import("@/push");
  expect(await ports.register("address")).toBe("d1");
  await ports.unregister("d1");
  expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual(["POST http://gateway.test/v1/me/devices", "DELETE http://gateway.test/v1/me/devices/d1"]);
  for (const request of sent) expect(request.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
  expect(await sent[0]?.json()).toEqual({ platform: "DEVICE_PLATFORM_ANDROID", pushToken: "address" });
});
