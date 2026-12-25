import "server-only";

export class ConfigurationError extends Error {}

export interface AdminConfig {
  /** Public origin of this app. Redirects and the CSRF check use it, never the Host header. */
  appOrigin: string;
  gatewayUrl: string;
  oidc: { issuer: string; clientId: string; clientSecret?: string; scopes: string };
  sessionIdleMs: number;
  sessionMaxMs: number;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function url(env: NodeJS.ProcessEnv, name: string): URL {
  const value = env[name];
  if (!value) throw new ConfigurationError(`${name} is required`);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigurationError(`${name} must be an absolute URL`);
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname))) {
    throw new ConfigurationError(`${name} must use https unless it is a loopback address`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ConfigurationError(`${name} must not contain credentials, a query or a fragment`);
  }
  return parsed;
}

function minutes(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = Number(env[name] || fallback);
  if (!Number.isInteger(value) || value < 1) throw new ConfigurationError(`${name} must be a positive whole number`);
  return value * 60_000;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AdminConfig {
  const origin = url(env, "APP_ORIGIN");
  if (origin.pathname !== "/") throw new ConfigurationError("APP_ORIGIN must not contain a path");
  if (!env.OIDC_CLIENT_ID) throw new ConfigurationError("OIDC_CLIENT_ID is required");
  return {
    appOrigin: origin.origin,
    gatewayUrl: url(env, "GATEWAY_URL").href.replace(/\/$/, ""),
    oidc: {
      issuer: url(env, "OIDC_ISSUER").href.replace(/\/$/, ""),
      clientId: env.OIDC_CLIENT_ID,
      clientSecret: env.OIDC_CLIENT_SECRET || undefined,
      scopes: env.OIDC_SCOPES || "openid email phone",
    },
    sessionIdleMs: minutes(env, "SESSION_IDLE_MINUTES", 60),
    sessionMaxMs: minutes(env, "SESSION_MAX_MINUTES", 12 * 60),
  };
}

let cached: AdminConfig | undefined;
export function config(): AdminConfig {
  return (cached ??= readConfig());
}
