import { expect, it } from "vitest";
import { canEnd, endCall } from "@/calls/end";
import type { Schemas } from "@/lib/api/client";
import { fakeApi, offline, refusal } from "./helpers";

const path = { groupId: "g", callId: "c" };
const call = (status: string) => ({ callId: "c", groupId: "g", initiatorAccountId: "asha", status: `CALL_STATUS_${status}` }) as Schemas["Call"];

it.each([
  ["who started it", "asha", "ACTIVE", true], ["the owner", "ravi", "ACTIVE", true], ["the owner, while it rings", "ravi", "RINGING", true],
  ["another member", "meera", "ACTIVE", false], ["nobody known yet", undefined, "ACTIVE", false], ["who started it, once it is over", "asha", "ENDED", false],
])("%s may end the call: %s, %s, %s", (_, me, status, may) => expect(canEnd(call(status), me, "ravi")).toBe(may));

it("does not take two unknown people for the same one", () => expect(canEnd(call("ACTIVE"), undefined, undefined)).toBe(false));

it("ends the call", async () => {
  const { api, sent } = fakeApi({});
  await endCall(api, path, "key-1");
  expect(sent).toEqual([{ what: "POST /v1/groups/g/calls/c/end", key: "key-1" }]);
});

it.each([["the server says no", refusal(403, "PERMISSION_DENIED"), "PERMISSION_DENIED"], ["there is no connection", offline(), "NETWORK"]])("fails when %s", async (_, answer, reason) => {
  await expect(endCall(fakeApi(answer).api, path, "k")).rejects.toMatchObject({ reason });
});
