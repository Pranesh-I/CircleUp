import { expect, it } from "vitest";
import { isSubject, REASONS, sendReport } from "@/groups/report";
import { fakeApi, offline, refusal } from "./helpers";

const photo = { subject: "PHOTO", subjectId: "p", groupId: "g" } as const;

it("sends what is reported, the reason and the text", async () => {
  const { api, sent } = fakeApi(Response.json({ report: {} }, { status: 201 }));
  await sendReport(api, photo, "REPORT_CATEGORY_SPAM", "  Third time \n", "key-1");
  expect(sent).toEqual([{
    what: "POST /v1/reports", key: "key-1", body: { subject: "REPORT_SUBJECT_PHOTO", subjectId: "p", groupId: "g", category: "REPORT_CATEGORY_SPAM", details: "Third time" },
  }]);
});

it.each([
  ["the group is no longer theirs", refusal(403, "NOT_A_MEMBER"), "NOT_A_MEMBER"], ["an earlier report was just closed", refusal(409, "CONFLICT"), "CONFLICT"], ["there is no connection", offline(), "NETWORK"],
])("fails when %s", async (_, answer, reason) => {
  await expect(sendReport(fakeApi(answer).api, photo, "REPORT_CATEGORY_OTHER", "", "k")).rejects.toMatchObject({ reason });
});

it("offers each reason once, and knows what can be reported", () => {
  expect(new Set(REASONS.map(([value]) => value)).size).toBe(5);
  expect(["ACCOUNT", "GROUP", "PHOTO", "EVENT", "MESSAGE", "", undefined].map(isSubject)).toEqual([true, true, true, true, false, false, false]);
});
