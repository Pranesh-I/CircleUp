import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, isCallPage, SECURITY_HEADERS } from "@/lib/security-headers";
import { readConfig } from "@/server/config";

const env = {
  NODE_ENV: "production",
  APP_ORIGIN: "https://app.example.com",
  GATEWAY_URL: "https://api-gateway:8080/",
  OIDC_ISSUER: "https://issuer.example.com/pool",
  OIDC_CLIENT_ID: "web",
} as const;

describe("configuration", () => {
  it("reads values and applies defaults", () => {
    expect(readConfig(env)).toMatchObject({
      appOrigin: "https://app.example.com", gatewayUrl: "https://api-gateway:8080",
      oidc: { issuer: "https://issuer.example.com/pool", clientId: "web", clientSecret: undefined },
      sessionIdleMs: 3_600_000, sessionMaxMs: 43_200_000,
    });
  });

  it.each([
    [{ APP_ORIGIN: undefined }, "APP_ORIGIN"],
    [{ OIDC_CLIENT_ID: "" }, "OIDC_CLIENT_ID"],
    [{ APP_ORIGIN: "http://app.example.com" }, "https"],
    [{ GATEWAY_URL: "http://api-gateway:8080" }, "https"],
    [{ OIDC_ISSUER: "http://localhost.evil.example" }, "https"],
    [{ APP_ORIGIN: "https://app.example.com/base" }, "path"],
    [{ STORAGE_ORIGIN: "http://photos.example.com" }, "https"],
    [{ STORAGE_ORIGIN: "https://photos.example.com/bucket" }, "path"],
    [{ STORAGE_ORIGIN: "https://*.example.com" }, "exact host"],
    [{ STORAGE_ORIGIN: "https://photos.example.com;x" }, "exact host"],
    [{ MAP_ORIGIN: "http://tiles.example.com" }, "https"],
    [{ MAP_ORIGIN: "https://tiles.example.com/planet" }, "path"],
    [{ LIVEKIT_ORIGIN: "ws://livekit.example.com" }, "wss"],
    [{ LIVEKIT_ORIGIN: "https://livekit.example.com" }, "wss"],
    [{ LIVEKIT_ORIGIN: "wss://livekit.example.com/rtc" }, "path"],
    [{ LIVEKIT_ORIGIN: "wss://*.livekit.cloud" }, "exact host"],
    [{ LIVEKIT_ORIGIN: "wss://key:secret@livekit.example.com" }, "credentials"],
    [{ SESSION_IDLE_MINUTES: "0" }, "SESSION_IDLE_MINUTES"],
  ])("refuses %j", (change, message) => {
    expect(() => readConfig({ ...env, ...change })).toThrow(message);
  });

  it("allows http on loopback", () => {
    expect(readConfig({ ...env, APP_ORIGIN: "http://localhost:3000" }).appOrigin).toBe("http://localhost:3000");
  });
});

it("the policy allows the configured storage address and nothing else", () => {
  const { storageOrigin } = readConfig({ ...env, STORAGE_ORIGIN: "https://photos.example.com/" });
  const policy = contentSecurityPolicy("abc", false, storageOrigin).split("; ");
  expect(policy).toContain("img-src 'self' data: https://photos.example.com");
  expect(policy).toContain("connect-src 'self' https://photos.example.com");
  expect(policy.filter((p) => p.includes("photos.example.com"))).toHaveLength(2);
  expect(readConfig(env).storageOrigin).toBeUndefined();
  expect(contentSecurityPolicy("abc", false)).toContain("connect-src 'self';");
});

it("a call's page may reach LiveKit at one wss address, and nothing else changes", () => {
  const { livekitOrigin } = readConfig({ ...env, LIVEKIT_ORIGIN: "wss://livekit.example.com:7443/" });
  expect(livekitOrigin).toBe("wss://livekit.example.com:7443");
  const usual = contentSecurityPolicy("abc", false, "https://photos.example.com");
  expect(contentSecurityPolicy("abc", false, "https://photos.example.com", livekitOrigin)).toBe(usual.replace("connect-src 'self' https://photos.example.com", "connect-src 'self' https://photos.example.com wss://livekit.example.com:7443"));
  expect(readConfig(env).livekitOrigin).toBeUndefined();
  expect(["/groups/g/calls/c", "/groups/g/calls/c/"].filter(isCallPage)).toHaveLength(2);
  expect(["/", "/groups/g/calls", "/groups/g/calls/", "/groups/g/calls/c/d", "/groups/g", "/x/groups/g/calls/c", "/groups/g/events/c"].filter(isCallPage)).toEqual([]);
});

it("the production policy allows no inline or evaluated code without the nonce", () => {
  const policy = contentSecurityPolicy("abc", false);
  expect(policy).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toContain("unsafe");
});

it("the map needs a worker from this app and nothing else, and the location only our own pages may ask for", () => {
  expect(contentSecurityPolicy("abc", false).split("; ").find((p) => p.startsWith("worker-src"))).toBe("worker-src 'self'");
  expect(contentSecurityPolicy("abc", false)).not.toContain("blob:");
  expect(SECURITY_HEADERS["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=(self)");
});
