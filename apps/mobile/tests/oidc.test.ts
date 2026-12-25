import { afterEach, describe, expect, it, vi } from "vitest";
import { authorizationUrl, CALLBACK, discover, exchangeCode, readCallback, refresh } from "@/auth/oidc";

const issuer = "https://issuer.test/pool";
const provider = { authorization: "https://login.test/authorize", token: "https://login.test/token" };
const attempt = { state: "st-1", nonce: "no-1", verifier: "ve-1" };
const reply = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
const idToken = (claims: object) => `h.${Buffer.from(JSON.stringify({ iss: issuer, aud: "app", nonce: "no-1", ...claims })).toString("base64url")}.s`;
afterEach(() => vi.unstubAllGlobals());

describe("sign-in", () => {
  it("asks with PKCE, state and nonce, and never shows the verifier", () => {
    const url = new URL(authorizationUrl(provider, "app", attempt, "challenge"));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code", client_id: "app", redirect_uri: CALLBACK, scope: "openid email phone", state: "st-1", nonce: "no-1", code_challenge: "challenge", code_challenge_method: "S256",
    });
  });

  it("reads the code of its own attempt", () => expect(readCallback(`${CALLBACK}?code=a%2Fb&state=st-1#`, attempt)).toBe("a/b"));

  it.each([
    ["another attempt", `${CALLBACK}?code=x&state=other`, "rejected"], ["no state", `${CALLBACK}?code=x`, "rejected"], ["no code", `${CALLBACK}?state=st-1`, "rejected"],
    ["another address", "circleup://auth/other?code=x&state=st-1", "rejected"], ["a refusal", `${CALLBACK}?error=access_denied&state=st-1`, "denied"],
    ["a failure", `${CALLBACK}?error=server_error&state=st-1`, "unavailable"],
  ])("refuses %s", (_, url, kind) => expect(() => readCallback(url, attempt)).toThrow(expect.objectContaining({ kind })));

  it("takes tokens only with the ID token of this attempt", async () => {
    reply({ access_token: "at", refresh_token: "rt", expires_in: 60, id_token: idToken({}) });
    const tokens = await exchangeCode(provider, issuer, "app", "code", attempt);
    expect(tokens).toMatchObject({ accessToken: "at", refreshToken: "rt" });
    expect(tokens).not.toHaveProperty("idToken");
    for (const claims of [{ nonce: "other" }, { aud: "other" }, { iss: "https://other.test" }]) {
      reply({ access_token: "at", id_token: idToken(claims) });
      await expect(exchangeCode(provider, issuer, "app", "code", attempt)).rejects.toMatchObject({ kind: "rejected" });
    }
    reply({ access_token: "at" });
    await expect(exchangeCode(provider, issuer, "app", "code", attempt)).rejects.toMatchObject({ kind: "rejected" });
  });

  it.each([[400, "rejected"], [429, "unavailable"], [503, "unavailable"]])("a renewal answered with %i is %s", async (status, kind) => {
    reply({ error: "invalid_grant" }, status);
    await expect(refresh(provider, "app", "rt")).rejects.toMatchObject({ kind });
  });

  it("keeps the refresh token if the provider sends no new one", async () => {
    reply({ access_token: "at2" });
    expect(await refresh(provider, "app", "rt")).toMatchObject({ accessToken: "at2", refreshToken: "rt" });
  });

  it("accepts only its own issuer, and protected addresses", async () => {
    const document = { issuer, authorization_endpoint: provider.authorization, token_endpoint: provider.token };
    reply(document);
    expect(await discover(issuer)).toEqual({ ...provider, revocation: undefined });
    for (const wrong of [{ issuer: "https://other.test" }, { token_endpoint: "http://login.test/token" }]) {
      reply({ ...document, ...wrong });
      await expect(discover(issuer)).rejects.toMatchObject({ kind: "unavailable" });
    }
  });
});
