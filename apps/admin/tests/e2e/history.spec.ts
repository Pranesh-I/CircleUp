import type { Page } from "@playwright/test";
import { expect, gateway, organizationAdmin, platformAdmin, signIn, test } from "./fixtures";

const row = (page: Page, name: string | RegExp) => page.getByRole("row").filter({ hasText: name });

test("photo, storage and call limits are edited in ordinary units", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username, "/rules");
  await expect(row(page, "Largest photo")).toContainText("10 MB");
  await expect(row(page, "Photo storage of a group")).toContainText("1 GB");
  await expect(row(page, "Most people in a call")).toContainText("8 people");
  await expect(row(page, "Longest call")).toContainText("60 minutes");

  await page.getByRole("link", { name: "Change rules" }).click();
  await page.getByLabel("Largest photo").fill("2,5");
  await expect(page.getByText("Enter a number of MB, for example 10 or 2.5.")).toBeVisible();
  await page.getByLabel("Largest photo").fill("2.5");
  await page.getByLabel("Photo storage of a group").fill("0.5");
  await page.getByLabel("Most people in a call").fill("6");
  await page.getByLabel("Longest call").fill("45");
  await page.getByRole("button", { name: "Check and publish" }).click();
  await expect(page.getByRole("dialog")).toContainText("Largest photo: from 10 MB to 2.5 MB");
  await expect(page.getByRole("dialog")).toContainText("Nothing is deleted.");
  await expect(page.getByRole("dialog")).toContainText("those who joined last have to leave");
  await page.getByRole("textbox", { name: "Reason" }).fill("Save storage");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByText("Published. Version 2")).toBeVisible();
  await expect(row(page, "Longest call")).toContainText("45 minutes");
  expect((await world("rulesOf", "GLOBAL"))!.rules).toMatchObject({ maximumImageBytes: "2500000", groupStorageBytes: "500000000", maximumCallParticipants: 6, maximumCallDurationSeconds: 2700, groupMaximumSize: 20 });
});

test("earlier versions show who, when, why and what changed, also across pages", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await platformAdmin(world, `${username}-other`, "Lena Vogt");
  await world("publishRules", `${username}-other`, "GLOBAL", "", { callsEnabled: false }, "Exam week");
  for (let size = 21; size <= 40; size++) await world("publishRules", username, "GLOBAL", "", { groupMaximumSize: size }, `Size ${size}`);
  await signIn(page, username, "/rules");
  await page.getByRole("link", { name: "Earlier versions" }).click();
  await expect(page.getByRole("heading", { name: "Earlier versions of the rules for everybody" })).toBeVisible();
  await expect(row(page, "In force")).toContainText(/22.*Priya Shah \(you\).*Size 40.*from 39 members to 40 members/);
  // The last one of this page is compared with one on the next.
  await expect(row(page, "Size 21")).toContainText("from 20 members to 21 members");
  await expect(row(page, "Exam week")).toHaveCount(0);
  await page.getByRole("link", { name: /^(Next|Older)/ }).click();
  await expect(row(page, "Exam week")).toContainText(/Lena Vogt.*Calls: from On to Off/);
  await expect(row(page, "Approved V1 defaults")).toContainText(/CircleUp itself.*The first version/);
  await expect(page.getByText("In force")).toHaveCount(0);
});

test("versions of an organization are for its administrators and the platform's", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  const other = await world("addOrganization", "Hill School");
  await signIn(page, username, "/rules/history");
  await expect(page.getByText("No rules have been set here yet.")).toBeVisible();
  await world("publishRules", username, "ORGANIZATION", organizationId, { maximumCallParticipants: 4 }, "Small calls");
  await page.reload();
  await expect(row(page, "Small calls")).toContainText("from Not set here to 4 people");
  for (const path of ["/rules/history?region=IN", `/rules/history?organization=${other}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "You may not do this" }), path).toBeVisible();
  }
});

test("the audit log says who did what, when and why, and narrows down to one person", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username, "/audit");
  await expect(page.getByText("Nothing has been written to the audit log yet.")).toBeVisible();

  const ravi = await world("register", `${username}-ravi`, "Ravi Kumar");
  const groupId = await world("addGroup", "Weekend Hikers", [`${username}-ravi`]);
  await world("addAudit", username, "ACCOUNT_SUSPENDED", ravi, { reason: "Threats" });
  await world("addAudit", username, "GROUP_SUSPENDED", groupId, { reason: "Spam", groupId });
  await world("addAudit", username, "REPORTED_PHOTO_VIEWED", "11111111-2222-3333-4444-555555555555", { reportId: "abcdef12-2222-3333-4444-555555555555", groupId });
  await page.reload();
  await expect(row(page, "Suspended an account")).toContainText(/Ravi Kumar.*Priya Shah \(you\).*Threats/);
  await expect(row(page, "Suspended a group")).toContainText(/Weekend Hikers.*Spam/);
  await expect(row(page, "Looked at a reported photo")).toContainText(/The photo of report abcdef12.*No reason recorded/);
  await expect(page.getByRole("row").nth(1)).toContainText("Looked at a reported photo"); // Newest first.

  await page.getByRole("link", { name: "Ravi Kumar: show only entries about this" }).click();
  await expect(row(page, "Suspended a group")).toHaveCount(0);
  await expect(row(page, "Suspended an account")).toBeVisible();
  await page.getByRole("link", { name: "Show all entries" }).click();
  await expect(row(page, "Suspended a group")).toBeVisible();
});

test("the audit log has pages, and a filter for one organization that they keep", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  const club = await world("addOrganization", "Riverside Club");
  await world("addOrganization", "Hill School");
  for (let i = 1; i <= 26; i++) await world("addAudit", username, "REPORT_RESOLVED", `${i}`.padStart(8, "0"), { reason: `Report ${i} is settled`, organizationId: club });
  await world("addAudit", username, "RULES_PUBLISHED", "r", { reason: "Not of the club" });
  await signIn(page, username, "/audit");
  await expect(row(page, "Not of the club")).toBeVisible();
  await expect(page.getByLabel("Organization")).toHaveCount(0);
  await page.goto(`/audit?organization=${club}`); // From the page of the organization.
  await expect(row(page, "Not of the club")).toHaveCount(0);
  await expect(row(page, "Report 26 is settled")).toBeVisible();
  await page.getByRole("link", { name: /^(Next|Older)/ }).click();
  await expect(row(page, "Report 1 is settled")).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(2);
  await expect(page).toHaveURL(new RegExp(`organization=${club}`));
});

test("an organization's administrator sees only its entries, and a failure can be tried again", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  const other = await world("addOrganization", "Hill School");
  await platformAdmin(world, `${username}-platform`);
  await world("addAudit", username, "REPORT_RESOLVED", "aaaaaaaa", { reason: "Ours", organizationId });
  await world("addAudit", `${username}-platform`, "REPORT_RESOLVED", "bbbbbbbb", { reason: "Theirs", organizationId: other });
  await signIn(page, username, "/audit");
  await expect(row(page, "Ours")).toBeVisible();
  await expect(row(page, "Theirs")).toHaveCount(0);
  await page.goto(`/audit?organization=${other}`);
  await expect(page.getByRole("heading", { name: "You may not do this" })).toBeVisible();
  // Twice, because one failure is repeated without telling anybody.
  for (let i = 0; i < 2; i += 1) await gateway("failNext", username, "listAuditEntries", { status: 503, reason: "UNAVAILABLE" });
  await page.goto("/audit");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(row(page, "Ours")).toBeVisible();
});
