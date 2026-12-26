import { beforeEach, expect, it, vi } from "vitest";
import { signOutEverywhere } from "@/account/sign-out-everywhere";
import { fakeApi, offline, refusal } from "./helpers";

const steps: string[] = [];
const phone = (hasStopped = true) => ({
  stopSharing: vi.fn(async () => { steps.push("stop sharing"); return hasStopped; }),
  signOut: vi.fn(async () => { steps.push("sign out here"); }),
});
beforeEach(() => { steps.length = 0; });

it("stops sharing, ends every session, and then this one", async () => {
  const { api, sent } = fakeApi({});
  await signOutEverywhere(api, "key-1", phone());
  expect(sent).toEqual([{ what: "POST /v1/me/sessions/revoke", key: "key-1" }]);
  expect(steps).toEqual(["stop sharing", "sign out here"]);
});

it("asks again while the location is still shared, and then goes on without that", async () => {
  const { api, sent } = fakeApi({});
  const mine = phone(false);
  await expect(signOutEverywhere(api, "k", mine)).rejects.toMatchObject({ reason: "STILL_SHARING" });
  expect(sent).toEqual([]);
  expect(mine.signOut).not.toHaveBeenCalled();
  await signOutEverywhere(api, "k", mine, true);
  expect(mine.stopSharing).toHaveBeenCalledOnce();
  expect(mine.signOut).toHaveBeenCalledOnce();
});

it.each([["the server says no", refusal(503, "UNAVAILABLE"), "UNAVAILABLE"], ["there is no connection", offline(), "NETWORK"]])("stays signed in when %s", async (_, answer, reason) => {
  const mine = phone();
  await expect(signOutEverywhere(fakeApi(answer).api, "k", mine)).rejects.toMatchObject({ reason });
  expect(mine.signOut).not.toHaveBeenCalled();
});
