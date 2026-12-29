import { describe, expect, it } from "vitest";
import { confirmCode, requestCode, saveName } from "@/account/profile";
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

describe("an address", () => {
  it.each([["email", "asha@example.com", "CONTACT_KIND_EMAIL"], ["phone", "+919876543210", "CONTACT_KIND_PHONE"]] as const)("asks for a code: %s", async (kind, address, sentKind) => {
    const { api, sent } = fakeApi(Response.json({}, { status: 201 }));
    await requestCode(api, { kind, address }, "key-1");
    expect(sent).toEqual([{ what: "POST /v1/me/contacts", key: "key-1", body: { kind: sentKind, address } }]);
  });
  it.each([...PROBLEMS, ["it was asked for a moment ago", refusal(429, "RESOURCE_EXHAUSTED"), "RESOURCE_EXHAUSTED"] as const])("gets no code when %s", async (_, answer, reason) => {
    await expect(requestCode(fakeApi(answer).api, { kind: "email", address: "a@b" }, "k")).rejects.toMatchObject({ reason });
  });

  it("is verified with the code", async () => {
    const { api, sent } = fakeApi({ contact: { verified: true } });
    await confirmCode(api, "c1", "012345", "key-1");
    expect(sent).toEqual([{ what: "POST /v1/me/contacts/c1/confirm", key: "key-1", body: { code: "012345" } }]);
  });
  it.each([["the code is wrong", refusal(400, "CONTACT_NOT_VERIFIED"), "CONTACT_NOT_VERIFIED"], ["there is no connection", offline(), "NETWORK"]])("stays unverified when %s", async (_, answer, reason) => {
    await expect(confirmCode(fakeApi(answer).api, "c1", "1", "k")).rejects.toMatchObject({ reason });
  });
});
