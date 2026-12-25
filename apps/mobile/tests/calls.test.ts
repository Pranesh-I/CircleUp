import { expect, it } from "vitest";
import { accountOf, isLiveKit } from "@/calls/rules";
import { listNames } from "@/lib/calls";

it("finds the account behind a seat", () => expect(["acc_1_seat", "acc_seat", "odd"].map(accountOf)).toEqual(["acc_1", "acc", ""]));

it.each([
  ["wss://localhost:7443", true], ["wss://localhost:7443/", true], ["ws://localhost:7443", false], ["wss://localhost:7444", false],
  ["wss://localhost:7443/x", false], ["wss://a@localhost:7443", false], ["wss://localhost:7443.evil.test", false], ["wss://localhost:7443?x=1", false], ["", false],
])("%s is the configured call server: %s", (address, isIt) => expect(isLiveKit(address, "wss://localhost:7443")).toBe(isIt));

it.each([
  ["ws://localhost:7442", true], ["ws://127.0.0.1:7442", true], ["ws://livekit.example.com", false], ["ws://localhost.evil.test:7442", false],
  ["ws://a@localhost:7442", false], ["ws://localhost:7442/x", false],
])("%s may be configured without TLS: %s", (origin, isIt) => expect(isLiveKit(origin, origin)).toBe(isIt));

it("lists names", () => expect([[], ["Asha"], ["Asha", "Ben"], ["Asha", "Ben", "Chitra"]].map(listNames)).toEqual(["", "Asha", "Asha and Ben", "Asha, Ben and Chitra"]));
