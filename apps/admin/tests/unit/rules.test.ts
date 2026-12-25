import { describe, expect, it } from "vitest";
import { ApiError, describeError } from "@/lib/api/errors";
import { applyEdits, differences, effectsOf, NUMBERS, numberText, regionName, rulesHref, type RuleSet, widerRules } from "@/lib/rules";

const GLOBAL: RuleSet = {
  registrationMinimumAge: 18, joinMinimumAge: 18, groupMinimumSize: 2, groupMaximumSize: 20, locationEnabled: true, imagesEnabled: true, expensesEnabled: true,
  callsEnabled: true, eventsEnabled: true, acceptedImageTypes: ["IMAGE_TYPE_PNG"], maximumImageBytes: "10000000", groupStorageBytes: "1000000000", maximumCallParticipants: 8, maximumCallDurationSeconds: 3600,
};

describe("the rules that are published", () => {
  it("keep everything that was not edited, because publishing replaces all of them", () => {
    const { rules, changes, errors } = applyEdits("GLOBAL", GLOBAL, { groupMaximumSize: " 10 ", callsEnabled: false });
    expect(rules).toEqual({ ...GLOBAL, groupMaximumSize: 10, callsEnabled: false });
    expect(errors).toEqual({});
    expect(changes).toEqual([
      { key: "callsEnabled", label: "Calls", before: "On", after: "Off" },
      { key: "groupMaximumSize", label: "Most members of a group", before: "20 members", after: "10 members" },
    ]);
  });

  it("follow a newer version wherever nothing was edited", () => {
    const edits = { groupMaximumSize: "10" };
    expect(applyEdits("GLOBAL", { ...GLOBAL, callsEnabled: false, groupMaximumSize: 15 }, edits).rules).toEqual({ ...GLOBAL, callsEnabled: false, groupMaximumSize: 10 });
    expect(applyEdits("GLOBAL", { ...GLOBAL, groupMaximumSize: 10 }, edits).changes).toEqual([]);
  });

  it("of a region or an organization can only switch off, so on means that nothing is set", () => {
    expect(applyEdits("REGION", {}, { callsEnabled: false }).rules).toEqual({ callsEnabled: false });
    expect(applyEdits("REGION", { callsEnabled: false }, { callsEnabled: true }).rules).toEqual({});
    expect(applyEdits("REGION", {}, { callsEnabled: true }).changes).toEqual([]);
    expect(applyEdits("GLOBAL", { ...GLOBAL, callsEnabled: false }, { callsEnabled: true }).rules).toEqual(GLOBAL);
  });

  it("may leave out what the wider rules say, but for everybody only the highest ages", () => {
    expect(applyEdits("ORGANIZATION", { groupMaximumSize: 10 }, { groupMaximumSize: "" })).toMatchObject({ rules: {}, changes: [{ before: "10 members", after: "Not set here" }] });
    expect(applyEdits("GLOBAL", { ...GLOBAL, joinMaximumAge: 60 }, { joinMaximumAge: "" })).toMatchObject({ rules: GLOBAL, changes: [{ before: "60 years", after: "No limit" }] });
    expect(applyEdits("GLOBAL", GLOBAL, { groupMaximumSize: "" }).errors).toHaveProperty("groupMaximumSize");
  });
});

describe("photo, storage and call limits", () => {
  const after = (edits: Parameters<typeof applyEdits>[2], current = GLOBAL) => applyEdits("GLOBAL", current, edits);

  it("are entered in MB, GB and minutes, and sent as bytes and seconds", () => {
    const { rules, changes } = after({ maximumImageBytes: "2.5", groupStorageBytes: "0.000000001", maximumCallParticipants: "6", maximumCallDurationSeconds: "1:30" });
    expect(rules).toEqual({ ...GLOBAL, maximumImageBytes: "2500000", groupStorageBytes: "1", maximumCallParticipants: 6, maximumCallDurationSeconds: 90 });
    expect(changes.map((c) => `${c.before} > ${c.after}`)).toEqual(["10 MB > 2.5 MB", "1 GB > 0.000000001 GB", "8 people > 6 people", "60 minutes > 1:30 minutes"]);
    expect(after({ maximumCallDurationSeconds: "1" }).changes[0]!.after).toBe("1 minute");
  });

  it("show every stored value exactly, so that entering the same text changes nothing", () => {
    for (const [key, value] of [["maximumImageBytes", "1"], ["maximumImageBytes", "10485760"], ["groupStorageBytes", "1073741824"], ["groupStorageBytes", "250000000000"], ["maximumCallDurationSeconds", 1], ["maximumCallDurationSeconds", 5400], ["maximumCallDurationSeconds", 3601]] as const) {
      const current = { ...GLOBAL, [key]: value };
      const text = numberText(current, NUMBERS.find((rule) => rule.key === key)!);
      expect(after({ [key]: text }, current), text).toEqual({ rules: current, changes: [], errors: {} });
    }
  });

  it.each([["maximumImageBytes", "0", "more than 0"], ["maximumImageBytes", "1.1234567", "MB"], ["maximumImageBytes", "10,5", "MB"], ["groupStorageBytes", "1 GB", "GB"], ["maximumCallDurationSeconds", "0:00", "more than 0"],
    ["maximumCallDurationSeconds", "1:75", "minutes"], ["maximumCallDurationSeconds", "1.5", "minutes"], ["maximumCallParticipants", "1", "2 or more"]] as const)("refuse %s of %j", (key, text, message) => {
    expect(after({ [key]: text })).toMatchObject({ errors: { [key]: expect.stringContaining(message) }, changes: [] });
  });
});

describe("entries that cannot be published", () => {
  it.each(["1.5", "-3", "ten", "2e1", "12345678"])("refuses %j", (text) => expect(applyEdits("GLOBAL", GLOBAL, { groupMaximumSize: text })).toMatchObject({ errors: { groupMaximumSize: expect.stringContaining("whole number") }, changes: [] }));

  it("refuses values below what anybody may set", () => {
    expect(applyEdits("GLOBAL", GLOBAL, { joinMinimumAge: "17", groupMinimumSize: "1" }).errors).toEqual({ joinMinimumAge: "Enter 18 or more.", groupMinimumSize: "Enter 2 or more." });
  });

  it("refuses a range that nobody fits in, also together with the wider rules", () => {
    expect(applyEdits("GLOBAL", GLOBAL, { groupMinimumSize: "30" }).errors).toHaveProperty("groupMinimumSize");
    expect(applyEdits("REGION", {}, { groupMinimumSize: "30" }, GLOBAL).errors.groupMinimumSize).toContain("lowest value would be 30 and the highest 20");
    expect(applyEdits("REGION", {}, { joinMaximumAge: "20" }, { ...GLOBAL, joinMinimumAge: 21 }).errors).toHaveProperty("joinMaximumAge");
    expect(applyEdits("REGION", {}, { groupMinimumSize: "30" }).errors).toEqual({}); // The wider rules are not known here. Group checks it.
  });

  it("refuses a youngest age below that of the wider rules, as Group does", () => {
    expect(applyEdits("ORGANIZATION", {}, { registrationMinimumAge: "19" }, { ...GLOBAL, registrationMinimumAge: 21 }).errors.registrationMinimumAge).toContain("21 or more");
  });
});

it("says what will happen, once for each kind of change and only when it gets stricter", () => {
  const effects = (after: RuleSet) => effectsOf(differences("GLOBAL", GLOBAL, after), GLOBAL, after);
  expect(effects({ ...GLOBAL, callsEnabled: false })).toEqual([expect.stringMatching(/^Calls: Running calls end within 5 seconds/)]);
  expect(effects({ ...GLOBAL, groupMaximumSize: 10 })).toEqual([expect.stringContaining("Nobody is removed")]);
  expect(effects({ ...GLOBAL, groupMaximumSize: 30 })).toEqual([]);
  expect(effects({ ...GLOBAL, joinMinimumAge: 21, joinMaximumAge: 60 })).toHaveLength(1);
  expect(effects({ ...GLOBAL, maximumImageBytes: "9000000", groupStorageBytes: "900000000" })).toEqual([expect.stringContaining("already there stay"), expect.stringContaining("Nothing is deleted")]);
  expect(effects({ ...GLOBAL, maximumImageBytes: "100000000" })).toEqual([]); // Compared as numbers, not as text.
  expect(effects({ ...GLOBAL, maximumCallParticipants: 4, maximumCallDurationSeconds: 60 })).toEqual([expect.stringContaining("joined last have to leave"), expect.stringContaining("ends now")]);
  expect(effects({ ...GLOBAL, maximumCallParticipants: 9 })).toEqual([expect.stringContaining("up to 8 people")]);
});

it("shows the wider limit only as far as it is known", () => {
  expect(widerRules("groupMaximumSize", { groupMaximumSize: 10 }, { groupMaximumSize: 10 }, GLOBAL)).toBe(GLOBAL);
  expect(widerRules("groupMaximumSize", { groupMaximumSize: 10 }, { groupMaximumSize: 10 })).toBeUndefined();
  expect(widerRules("groupMaximumSize", { groupMaximumSize: 30 }, { groupMaximumSize: 20 })).toEqual({ groupMaximumSize: 20 });
  expect(widerRules("joinMaximumAge", {}, {})).toEqual({}); // No limit anywhere.
});

it("names regions and leads to the rules of a scope", () => {
  expect([regionName("IN"), regionName("IN-KA"), regionName("QX"), regionName("?")]).toEqual(["India (IN)", "India (IN-KA)", "QX", "?"]);
  expect(rulesHref({ kind: "GLOBAL", id: "" })).toBe("/rules");
  expect(rulesHref({ kind: "REGION", id: "IN" }, "/edit")).toBe("/rules/edit?region=IN");
  expect(rulesHref({ kind: "ORGANIZATION", id: "o1" }, "", { published: "3" })).toBe("/rules?organization=o1&published=3");
});

it("explains a contradiction in words", () => {
  expect(describeError(new ApiError(422, "CONTRADICTORY_RULES", "Together with the other rules that apply, group_minimum_size would be above group_maximum_size")))
    .toBe("These rules do not fit together. Together with the other rules that apply, group minimum size would be above group maximum size.");
});
