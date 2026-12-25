import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, SECURITY_HEADERS } from "@/lib/security-headers";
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
    [{ GATEWAY_URL: "https://key:secret@api-gateway:8080" }, "credentials"],
    [{ STORAGE_ORIGIN: "http://photos.example.com" }, "https"],
    [{ STORAGE_ORIGIN: "https://photos.example.com/bucket" }, "path"],
    [{ STORAGE_ORIGIN: "https://*.example.com" }, "exact host"],
    [{ STORAGE_ORIGIN: "https://photos.example.com;x" }, "exact host"],
    [{ SESSION_IDLE_MINUTES: "0" }, "SESSION_IDLE_MINUTES"],
  ])("refuses %j", (change, message) => {
    expect(() => readConfig({ ...env, ...change })).toThrow(message);
  });

  it("allows http on loopback", () => {
    expect(readConfig({ ...env, APP_ORIGIN: "http://localhost:3200" }).appOrigin).toBe("http://localhost:3200");
  });
});

it("the production policy allows no inline or evaluated code without the nonce", () => {
  const policy = contentSecurityPolicy("abc", false);
  expect(policy).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toContain("unsafe");
});

it("pages reach nothing outside this app and use no camera, microphone or location", () => {
  const policy = contentSecurityPolicy("abc", false).split("; ");
  expect(policy).toContain("connect-src 'self'");
  expect(policy).toContain("img-src 'self' data:");
  expect(policy.join()).not.toMatch(/https?:|blob:|\*/);
  expect(SECURITY_HEADERS["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=()");
});

it("pages may load pictures, and nothing else, from the one address of the photos", () => {
  const { storageOrigin } = readConfig({ ...env, STORAGE_ORIGIN: "https://photos.example.com/" });
  const policy = contentSecurityPolicy("abc", false, storageOrigin).split("; ");
  expect(policy.filter((rule) => rule.includes("photos.example.com"))).toEqual(["img-src 'self' data: https://photos.example.com"]);
  expect(readConfig(env).storageOrigin).toBeUndefined();
});

it("the app has the colours of the design", () => {
  const colours = (path: string) => [...readFileSync(path, "utf8").matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => `${name} ${value}`);
  // Light, the faces, dark; the design lists the faces last.
  expect(colours("src/app/globals.css").sort()).toEqual(colours("../../docs/design/tokens.css").sort());
});
