import type { Page } from "@playwright/test";
import { expect, gateway, hold, organizationAdmin, platformAdmin, signIn, test } from "./fixtures";

const row = (page: Page, name: string | RegExp) => page.getByRole("list", { name: "Reports" }).getByRole("listitem").filter({ hasText: name });
const dialog = (page: Page) => page.getByRole("dialog");
const operations = async (world: (name: "auditLog") => Promise<{ operation: string }[]>) => (await world("auditLog")).map((e) => e.operation.replace("AUDIT_OPERATION_", ""));

test("reviews a reported photo, deletes it and resolves the report", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await world("register", `${username}-ravi`, "Ravi Kumar");
  const groupId = await world("addGroup", "Weekend Hikers", [`${username}-ravi`]);
  const reportId = await world("addReport", `${username}-ravi`, groupId, "PHOTO", { category: "INAPPROPRIATE_CONTENT", details: "This does not\nbelong here." });
  await signIn(page, username, "/reports");
  await expect(row(page, "Weekend Hikers")).toContainText(/Inappropriate content.*Open/);
  await page.getByRole("link", { name: "A photo, in Weekend Hikers" }).click();
  await expect(page.getByRole("heading", { name: "Report: Inappropriate content" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ravi Kumar" })).toBeVisible();

  await page.getByRole("button", { name: "Start the review" }).click();
  await expect(page.getByText("The report is now in review.")).toBeFocused();
  await expect(page.getByText("In review", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start the review" })).toHaveCount(0);

  // Nothing is asked for and nothing is written before the button is pressed, and the page says so first.
  await expect(page.getByText("Looking at the photo is written to the audit log, with your name and the time.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Look at the photo" })).toHaveAccessibleDescription(/written to the audit log/);
  expect(await operations(world)).toEqual([]);
  await page.getByRole("button", { name: "Look at the photo" }).click();
  const photo = page.getByRole("img", { name: "The reported photo" });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(1);
  await expect(page.getByText("At the lake")).toBeVisible();
  expect(await operations(world)).toEqual(["REPORTED_PHOTO_VIEWED"]);
  await page.getByRole("button", { name: "Hide the photo" }).click();
  await expect(photo).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Look at the photo" })).toBeFocused();

  await page.getByRole("button", { name: "Delete the photo" }).click();
  await expect(dialog(page)).toContainText("cannot be brought back. The report stays open.");
  await hold(page.getByRole("button", { name: "Delete now" }));
  await expect(page.getByText("Say why, in a few words.")).toBeVisible();
  expect(await world("photoExists", reportId)).toBe(true);
  await page.getByRole("textbox", { name: "Reason" }).fill("Breaks the rules");
  await hold(page.getByRole("button", { name: "Delete now" }));
  await expect(page.getByText("The photo was deleted. The report is still open")).toBeFocused();
  expect(await world("photoExists", reportId)).toBe(false);
  expect((await world("reportOf", reportId)).status).toBe("REPORT_STATUS_REVIEWING");

  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(dialog(page)).toContainText("A closed report cannot be opened again.");
  await page.getByRole("textbox", { name: "What you decided, and why" }).fill("Deleted the photo");
  await page.getByRole("button", { name: "Resolve now" }).click();
  await expect(page.getByText("The report was resolved.")).toBeFocused();
  await expect(page.getByText("This report is closed and cannot be opened again.")).toBeVisible();
  await expect(page.getByText("Deleted the photo", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /photo|Resolve|Dismiss/ })).toHaveCount(0);
  expect(await operations(world)).toEqual(["REPORT_RESOLVED", "REPORTED_PHOTO_DELETED", "REPORTED_PHOTO_VIEWED"]);

  await page.goto("/reports");
  await expect(page.getByText("There is no report with this status.")).toBeVisible();
  await page.getByLabel("Status").selectOption("All");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(row(page, "Weekend Hikers")).toContainText("Resolved");
});

test("a link that no longer works is not replaced without asking, because each look is audited", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  const reportId = await world("addReport", username, await world("addGroup", "Weekend Hikers", [username]), "PHOTO");
  await world("setLinkSeconds", 0);
  await signIn(page, username, `/reports/${reportId}`);
  await page.getByRole("button", { name: "Look at the photo" }).click();
  await expect(page.getByText("The photo could not be loaded.")).toBeVisible();
  expect(await operations(world)).toEqual(["REPORTED_PHOTO_VIEWED"]);
  await world("setLinkSeconds", 60);
  await page.getByRole("button", { name: "Look at the photo" }).click();
  await expect(page.getByRole("img", { name: "The reported photo" })).toBeVisible();
  await expect(page.getByText("The photo could not be loaded.")).toHaveCount(0);
  expect(await operations(world)).toHaveLength(2);
});

test("a report that somebody else closed shows no photo and offers nothing", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  const groupId = await world("addGroup", "Weekend Hikers", [username]);
  const [first, second] = [await world("addReport", username, groupId, "PHOTO"), await world("addReport", username, groupId, "GROUP")];
  await signIn(page, username, `/reports/${first}`);
  await page.getByRole("button", { name: "Look at the photo" }).click();
  await expect(page.getByRole("img", { name: "The reported photo" })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await page.getByRole("textbox", { name: "What you decided, and why" }).fill("Nothing wrong");
  await world("closeReport", first);
  await page.getByRole("button", { name: "Dismiss now" }).click();
  await expect(page.getByText("Closed elsewhere")).toBeVisible();
  await expect(page.getByRole("img", { name: "The reported photo" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /photo|Resolve|Dismiss/ })).toHaveCount(0);
  expect((await world("reportOf", first)).resolution).toBe("Closed elsewhere");

  // No photo, so no word about one. An unclear answer is repeated without closing it twice.
  await page.goto(`/reports/${second}`);
  await expect(page.getByRole("button", { name: /photo/ })).toHaveCount(0);
  await gateway("failNext", username, "resolveReport", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByRole("button", { name: "Dismiss" }).click();
  await page.getByRole("textbox", { name: "What you decided, and why" }).fill("Nothing wrong");
  await page.getByRole("button", { name: "Dismiss now" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("That took too long.");
  await page.getByRole("button", { name: "Dismiss now" }).click();
  await expect(page.getByText("The report was dismissed.")).toBeVisible();
  expect(await operations(world)).toEqual(["REPORT_RESOLVED", "REPORTED_PHOTO_VIEWED"]);
});

test("organizations handle their own reports, the platform those of groups without one", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  await world("register", `${username}-ravi`, "Ravi Kumar");
  await world("setRole", organizationId, `${username}-ravi`, "MEMBER");
  const ours = await world("addReport", username, await world("addGroup", "Book Club", [username], organizationId), "ACCOUNT", { subject: `${username}-ravi`, category: "HARASSMENT" });
  const independent = await world("addReport", username, await world("addGroup", "Weekend Hikers", [username]), "EVENT");
  await signIn(page, username, "/reports?status=all");
  await expect(row(page, "Book Club")).toContainText("Harassment");
  await expect(row(page, "Weekend Hikers")).toHaveCount(0);
  await page.goto(`/reports/${independent}`);
  await expect(page.getByRole("heading", { name: "You may not do this" })).toBeVisible();
  await page.goto(`/reports/${ours}`);
  await expect(page.getByRole("link", { name: "Ravi Kumar" })).toBeVisible();

  // Now as a platform administrator who does not administer the organization.
  await world("setPlatformAdmin", username);
  await world("setRole", organizationId, username, "MEMBER");
  await page.goto("/reports?status=all");
  await expect(row(page, "Weekend Hikers")).toBeVisible();
  await expect(row(page, "Book Club")).toHaveCount(0);
  await page.goto(`/reports/${ours}`);
  await expect(page.getByRole("heading", { name: "You may not do this" })).toBeVisible();
  await page.goto(`/reports/${independent}`);
  await expect(page.getByText("Administrators cannot look into events.")).toBeVisible();
});
