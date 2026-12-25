// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { accountOf, CallConnection, isLiveKit, refuseWebRequestsTo } from "@/lib/call-connection";
import { TOKEN_START } from "../fakes/jwt.ts";

const ORIGIN = "wss://livekit.example.com";
const TOKEN = `${TOKEN_START}.secret.token`;

it("accepts only the configured address", () => {
  expect([ORIGIN, `${ORIGIN}/`, `${ORIGIN}:443`].map((url) => isLiveKit(url, ORIGIN))).toEqual([true, true, true]);
  for (const url of ["", "livekit.example.com", "ws://livekit.example.com", "https://livekit.example.com", `${ORIGIN}.evil.example`, `${ORIGIN}:7443`, `${ORIGIN}/rtc`, `${ORIGIN}/?a=1`, `${ORIGIN}/#a`, "wss://a:b@livekit.example.com"]) {
    expect(isLiveKit(url, ORIGIN), url).toBe(false);
  }
});

it("finds the person before the last underscore", () => {
  expect(["a-1_seat", "a_b_seat", "seat"].map(accountOf)).toEqual(["a-1", "a_b", ""]);
});

it("never opens a connection to another server, and says nothing about the token", async () => {
  const socket = vi.fn();
  vi.stubGlobal("WebSocket", socket);
  const connection = new CallConnection(ORIGIN, vi.fn(), vi.fn());
  const error: unknown = await connection.open("wss://evil.example.com", TOKEN).catch((reason: unknown) => reason);
  expect(error).toMatchObject({ reason: "CALL_SERVER_UNKNOWN" });
  expect(socket).not.toHaveBeenCalled();
  expect(JSON.stringify([error, String(error), (error as Error).stack])).not.toContain(TOKEN_START);
});

it("refuses web requests to LiveKit before the browser sees them, and no others", async () => {
  const sent = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", sent);
  refuseWebRequestsTo(ORIGIN);
  for (const target of [`https://livekit.example.com/rtc/v1/validate?access_token=${TOKEN}`, new URL("https://livekit.example.com/settings/regions"), new Request("https://livekit.example.com/")]) {
    const error: unknown = await fetch(target).catch((reason: unknown) => reason);
    expect(String(error)).toBe("TypeError: Refused");
  }
  expect(sent).not.toHaveBeenCalled();
  await fetch("/api/v1/groups");
  await fetch("https://photos.example.com/");
  expect(sent).toHaveBeenCalledTimes(2);
});
