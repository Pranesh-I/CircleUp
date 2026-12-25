import "server-only";

export class ConfigurationError extends Error {}

export interface WebConfig {
  /** Public origin of this app. Redirects and the CSRF check use it, never the Host header. */
  appOrigin: string;
  gatewayUrl: string;
  /** Where signed photo links lead. The only other origin that pages may reach. Without it there are no photos. */
  storageOrigin?: string;
  /** The map provider. Only this server talks to it. Without it there is a list and no map. */
  mapOrigin?: string;
  /** LiveKit, for sound and video. Only the page of a call may connect to it. Without it calls are not offered. */
  livekitOrigin?: string;
  oidc: { issuer: string; clientId: string; clientSecret?: string; scopes: string };
  sessionIdleMs: number;
  sessionMaxMs: number;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function url(env: NodeJS.ProcessEnv, name: string, scheme: "http" | "ws" = "http"): URL {
  const value = env[name];
  if (!value) throw new ConfigurationError(`${name} is required`);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigurationError(`${name} must be an absolute URL`);
  }
  if (parsed.protocol !== `${scheme}s:` && !(parsed.protocol === `${scheme}:` && LOOPBACK.has(parsed.hostname))) {
    throw new ConfigurationError(`${name} must use ${scheme}s unless it is a loopback address`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ConfigurationError(`${name} must not contain credentials, a query or a fragment`);
  }
  return parsed;
}

/** For the Content-Security-Policy or a fixed provider, so it must be one exact origin: no path, no wildcard. */
function exactOrigin(env: NodeJS.ProcessEnv, name: string, scheme?: "ws"): string | undefined {
  if (!env[name]) return undefined;
  const { origin, pathname, hostname } = url(env, name, scheme);
  if (pathname !== "/") throw new ConfigurationError(`${name} must not contain a path`);
  if (!/^([a-z0-9.-]+|\[[0-9a-f:.]+\])$/.test(hostname)) throw new ConfigurationError(`${name} must name one exact host`);
  return origin;
}

function minutes(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = Number(env[name] || fallback);
  if (!Number.isInteger(value) || value < 1) throw new ConfigurationError(`${name} must be a positive whole number`);
  return value * 60_000;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): WebConfig {
  const origin = url(env, "APP_ORIGIN");
  if (origin.pathname !== "/") throw new ConfigurationError("APP_ORIGIN must not contain a path");
  if (!env.OIDC_CLIENT_ID) throw new ConfigurationError("OIDC_CLIENT_ID is required");
  return {
    appOrigin: origin.origin,
    gatewayUrl: url(env, "GATEWAY_URL").href.replace(/\/$/, ""),
    storageOrigin: exactOrigin(env, "STORAGE_ORIGIN"),
    mapOrigin: exactOrigin(env, "MAP_ORIGIN"),
    livekitOrigin: exactOrigin(env, "LIVEKIT_ORIGIN", "ws"),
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

let cached: WebConfig | undefined;
export function config(): WebConfig {
  return (cached ??= readConfig());
}
