import { describe, expect, it } from "vitest";
import { saveName } from "@/account/profile";
import { fakeApi, offline, refusal } from "./helpers";

const PROBLEMS: [string, Response | Error, string][] = [["the server says no", refusal(400, "INVALID_ARGUMENT"), "INVALID_ARGUMENT"], ["there is no connection", offline(), "NETWORK"]];

describe("one's name", () => {
  it("is saved", async () => {
    const { api, sent } = fakeApi({ account: { displayName: "Asha" } });
    await saveName(api, "Asha", "key-1");
    expect(sent).toEqual([{ what: "PATCH /v1/me", key: "key-1", body: { displayName: "Asha" } }]);
  });
  it.each(PROBLEMS)("is not saved when %s", async (_, answer, reason) => {
    await expect(saveName(fakeApi(answer).api, "Asha", "k")).rejects.toMatchObject({ reason });
  });
});
