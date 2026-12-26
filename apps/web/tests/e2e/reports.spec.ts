import type { Page } from "@playwright/test";
import { expect, gateway, signIn, test } from "./fixtures";

/** Asha (`username`) is a member. Ravi owns the group. */
async function hikers(username: string) {
  const ravi = `${username}-r`;
  const [me, raviId] = [await gateway("register", username, "Asha"), await gateway("register", ravi, "Ravi")];
  const groupId = await gateway("createGroup", "Weekend hikers", [ravi, username]);
  return { ravi, me, raviId, groupId, path: `/groups/${groupId}` };
}
async function report(page: Page, title: string, reason: string, details = "") {
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await dialog.getByLabel("Reason").selectOption(reason);
  await dialog.getByLabel("What happened?").fill(details);
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByText("Your report was sent.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
}

test("reports a member and the group", async ({ page, username }) => {
  const { me, raviId, groupId, path } = await hikers(username);
  await signIn(page, username, path);
  await expect(page.getByRole("button", { name: "Report Asha" })).toHaveCount(0);
  await page.getByRole("button", { name: "Report Ravi" }).click();
  // Without a reason nothing is sent.
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByLabel("Reason")).toBeFocused();
  expect(await gateway("reportsIn", groupId)).toEqual([]);
  await report(page, "Report Ravi", "Harassment", " He shouts. ");
  await expect(page.getByRole("button", { name: "Report Ravi" })).toBeFocused();

  await page.getByRole("button", { name: "Report this group" }).click();
  await report(page, "Report Weekend hikers", "Spam");
  expect(await gateway("reportsIn", groupId)).toMatchObject([
    { subject: "REPORT_SUBJECT_ACCOUNT", subjectId: raviId, category: "REPORT_CATEGORY_HARASSMENT", details: "He shouts.", reporterAccountId: me },
    { subject: "REPORT_SUBJECT_GROUP", subjectId: groupId, category: "REPORT_CATEGORY_SPAM", details: "" },
  ]);
});

test("reports a photo and an event of somebody else, not one's own", async ({ page, username }) => {
  const { ravi, groupId, path } = await hikers(username);
  const photoId = await gateway("addPhoto", groupId, ravi, "Lake view", 0);
  await gateway("addPhoto", groupId, username, "My own", 1);
  const eventId = await gateway("addEvent", groupId, ravi, "Night walk", 600);
  const own = await gateway("addEvent", groupId, username, "Breakfast", 900);
  await signIn(page, username, `${path}/photos`);
  await page.getByRole("button", { name: "Open: My own" }).click();
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Report" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Open: Lake view" }).click();
  const viewer = page.getByRole("dialog", { name: "Lake view" });
  await viewer.getByRole("button", { name: "Report" }).click();
  await report(page, "Report this photo", "Inappropriate content");
  await expect(viewer).toBeVisible(); // Only the question was closed.

  await page.goto(`${path}/events/${own}`);
  await expect(page.getByRole("heading", { name: "Breakfast" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Report" })).toHaveCount(0);
  await page.goto(`${path}/events/${eventId}`);
  await page.getByRole("button", { name: "Report this event" }).click();
  await report(page, "Report “Night walk”", "Something else");
  expect(await gateway("reportsIn", groupId)).toMatchObject([{ subject: "REPORT_SUBJECT_PHOTO", subjectId: photoId }, { subject: "REPORT_SUBJECT_EVENT", subjectId: eventId }]);
});

test("keeps what was typed when a report fails, and sends it once", async ({ page, username }) => {
  const { groupId, path } = await hikers(username);
  await signIn(page, username, path);
  await page.getByRole("button", { name: "Report Ravi" }).click();
  const dialog = page.getByRole("dialog", { name: "Report Ravi" });
  await dialog.getByLabel("Reason").selectOption("Spam");
  await dialog.getByLabel("What happened?").fill("Adverts");
  await gateway("failNext", username, "createReport", { status: 503, reason: "UNAVAILABLE" });
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("alert")).toContainText("temporarily unavailable");
  await expect(dialog.getByLabel("What happened?")).toHaveValue("Adverts");
  await dialog.getByRole("button", { name: "Send report" }).dblclick();
  await expect(dialog.getByText("Your report was sent.")).toBeVisible();
  expect(await gateway("reportsIn", groupId)).toHaveLength(1);
});
