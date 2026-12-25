import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { useSyncExternalStore } from "react";
import { config } from "@/config";
import { createApiClient } from "@/lib/api/client";
import * as oidc from "./oidc";
import { Session } from "./session";

const KEY = "circleup.session";
/** Readable only on this phone while it is unlocked, and not part of a backup. */
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

let known: Promise<oidc.Provider> | undefined;
const provider = () => (known ??= oidc.discover(config.oidcIssuer).catch((error: unknown) => {
  known = undefined;
  throw error;
}));

export const session = new Session({
  load: async () => JSON.parse(await SecureStore.getItemAsync(KEY, options) ?? "null") as oidc.Tokens | null ?? undefined,
  save: (tokens) => SecureStore.setItemAsync(KEY, JSON.stringify(tokens), options),
  clear: () => SecureStore.deleteItemAsync(KEY, options),
}, async (refreshToken) => oidc.refresh(await provider(), config.oidcClientId, refreshToken));

export const api = createApiClient({ baseUrl: config.apiUrl, fetch: session.fetch });
export const useSessionState = () => useSyncExternalStore(session.subscribe, () => session.state);

const toUrlBase64 = (text: string) => text.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => toUrlBase64(btoa(String.fromCharCode(...Crypto.getRandomBytes(32))));

/** False if the person closed the sign-in page. */
export async function signIn(): Promise<boolean> {
  const attempt = { state: random(), nonce: random(), verifier: random() };
  const challenge = toUrlBase64(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, attempt.verifier, { encoding: Crypto.CryptoEncoding.BASE64 }));
  const found = await provider();
  const result = await WebBrowser.openAuthSessionAsync(oidc.authorizationUrl(found, config.oidcClientId, attempt, challenge), oidc.CALLBACK);
  if (result.type !== "success") return false;
  await session.begin(await oidc.exchangeCode(found, config.oidcIssuer, config.oidcClientId, oidc.readCallback(result.url, attempt), attempt));
  return true;
}

export async function signOut(): Promise<void> {
  const refreshToken = await session.end();
  if (refreshToken) void provider().then((found) => oidc.revoke(found, config.oidcClientId, refreshToken)).catch(() => undefined);
}
