import { describe, expect, it } from "vitest";
import { changePreferences, isOn, loadPreferences, type Preferences, showsWords } from "@/account/notifications";
import { fakeApi, offline, refusal } from "./helpers";

const CALLS = "NOTIFICATION_KIND_INCOMING_CALL", EVENTS = "NOTIFICATION_KIND_EVENT_CHANGED", OTHER = "NOTIFICATION_KIND_EXPENSE_CHANGED";
const before: Preferences = { pushEnabled: true, emailEnabled: true, smsEnabled: false, mutedKinds: [OTHER, EVENTS] };
const URL = "/v1/me/notification-preferences";

it("reads what is on", () => expect([isOn(before), isOn(before, CALLS), isOn(before, EVENTS), isOn({}), isOn({}, CALLS)]).toEqual([true, true, false, false, true]));

it("shows names and words until somebody hides them", () => expect([showsWords({}), showsWords({ hidePreviews: false }), showsWords({ hidePreviews: true })]).toEqual([true, true, false]));

describe("a change", () => {
  it.each([
    ["switches one kind off", { kind: CALLS, isOn: false }, { ...before, mutedKinds: [OTHER, EVENTS, CALLS] }], ["switches one kind on", { kind: EVENTS, isOn: true }, { ...before, mutedKinds: [OTHER] }],
    ["does not mute twice", { kind: EVENTS, isOn: false }, before], ["switches everything off", { isOn: false }, { ...before, pushEnabled: false }],
    ["hides names and words", { showsWords: false }, { ...before, hidePreviews: true }], ["shows names and words", { showsWords: true }, { ...before, hidePreviews: false }],
  ] as const)("%s, and keeps the rest as it is saved now", async (_, change, wanted) => {
    const { api, sent } = fakeApi({ preferences: before }, { preferences: wanted });
    expect(await changePreferences(api, change, "key-1")).toEqual(wanted);
    expect(sent).toEqual([{ what: `GET ${URL}`, key: null }, { what: `PUT ${URL}`, key: "key-1", body: { preferences: wanted } }]);
  });

  it.each([["the server says no", refusal(503, "UNAVAILABLE"), "UNAVAILABLE"], ["there is no connection", offline(), "NETWORK"]])("fails when %s", async (_, answer, reason) => {
    await expect(changePreferences(fakeApi({ preferences: before }, answer).api, { isOn: false }, "k")).rejects.toMatchObject({ reason });
    const { api, sent } = fakeApi(answer);
    await expect(changePreferences(api, { isOn: false }, "k")).rejects.toMatchObject({ reason });
    expect(sent).toHaveLength(1); // Never saves without knowing what is saved now.
    await expect(loadPreferences(api)).rejects.toMatchObject({ reason });
  });
});
