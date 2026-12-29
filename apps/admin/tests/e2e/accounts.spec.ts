import type { Page } from "@playwright/test";
import { expect, gateway, organizationAdmin, platformAdmin, signIn, test } from "./fixtures";

const row = (page: Page, name: string | RegExp) => page.getByRole("row").filter({ hasText: name });
const dialog = (page: Page) => page.getByRole("dialog");
const reason = (page: Page) => page.getByRole("textbox", { name: "Reason" });

test("finds an account by name and by address, suspends it with a reason and reinstates it", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await world("register", `${username}-ravi`, "Ravi Kumar");
  await world("register", `${username}-asha`, "Asha Rao");
  const club = await world("addOrganization", "Riverside Club");
  await world("setRole", club, `${username}-ravi`, "MEMBER");
  await signIn(page, username, "/accounts");
  await expect(page.getByRole("row")).toHaveCount(4);
  await page.getByLabel("Name, or a whole email address").fill("asha");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(row(page, "Ravi Kumar")).toHaveCount(0);
  await expect(row(page, "Asha Rao")).toBeVisible();
  await page.getByLabel("Name, or a whole email address").fill(`${username}-RAVI@example.com`);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(row(page, "Asha Rao")).toHaveCount(0);
  await expect(row(page, "Ravi Kumar")).toContainText("Active");
  await expect(page.getByRole("main")).not.toContainText(/organi[sz]ation|Riverside/i);

  await page.getByRole("link", { name: "Ravi Kumar" }).click();
  await expect(page.getByRole("heading", { name: "Ravi Kumar" })).toBeVisible();
  await expect(page.getByText(`${username}-ravi@example.com`)).toBeVisible();
  await page.getByRole("button", { name: "Suspend this account" }).click();
  await expect(dialog(page)).toContainText("Their calls and location sharing end within 5 seconds.");
  await page.getByRole("button", { name: "Suspend now" }).click();
  await expect(page.getByText("Say why, in a few words.")).toBeVisible();
  expect((await world("accountOf", `${username}-ravi`))!.status).toBe("ACCOUNT_STATUS_ACTIVE");
  await reason(page).fill("Threats");
  await page.getByRole("button", { name: "Suspend now" }).click();
  await expect(page.getByText("Ravi Kumar was suspended.")).toBeFocused();
  await expect(page.getByText("Suspended", { exact: true })).toBeVisible();
  expect(await world("auditLog")).toMatchObject([{ operation: "AUDIT_OPERATION_ACCOUNT_SUSPENDED", reason: "Threats" }]);

  await page.getByRole("button", { name: "Reinstate this account" }).click();
  await reason(page).fill("Talked it over");
  await page.getByRole("button", { name: "Reinstate now" }).click();
  await expect(page.getByText("Ravi Kumar was reinstated.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Suspend this account" })).toBeEnabled();
  await page.getByRole("link", { name: "Audit log of this account" }).click();
  await expect(row(page, "Suspended an account")).toContainText("Threats");
  await expect(row(page, "Reinstated an account")).toContainText("Talked it over");
});

test("a repeat after an unclear answer suspends once", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  const ravi = await world("register", `${username}-ravi`, "Ravi Kumar");
  await signIn(page, username, `/accounts/${ravi}`);
  await gateway("failNext", username, "suspendAccount", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByRole("button", { name: "Suspend this account" }).click();
  await reason(page).fill("Threats");
  await page.getByRole("button", { name: "Suspend now" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("That took too long.");
  await page.getByRole("button", { name: "Suspend now" }).click();
  await expect(page.getByText("Ravi Kumar was suspended.")).toBeVisible();
  expect(await world("auditLog")).toHaveLength(1);
});

test("nobody can suspend themselves or a deleted account", async ({ page, username, world }) => {
  const me = await platformAdmin(world, username);
  const gone = await world("register", `${username}-gone`, "");
  await world("setAccountStatus", `${username}-gone`, "ACCOUNT_STATUS_DELETED");
  await signIn(page, username, `/accounts/${me}`);
  await expect(page.getByText("You cannot suspend your own account.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Suspend/ })).toHaveCount(0);
  await page.goto(`/accounts/${gone}`);
  await expect(page.getByText("This account was deleted. Nothing can be changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Suspend|Reinstate)/ })).toHaveCount(0);
  await page.goto("/accounts/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto("/accounts?q=nobody-like-this");
  await expect(page.getByText("Nobody fits this search.")).toBeVisible();
});

test("an organization's administrator sees its members without contacts, and cannot suspend", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  const other = await world("addOrganization", "Hill School");
  const ravi = await world("register", `${username}-ravi`, "Ravi Kumar");
  await world("setRole", organizationId, `${username}-ravi`, "MEMBER");
  await world("setRole", other, `${username}-ravi`, "MEMBER");
  const lena = await world("register", `${username}-lena`, "Lena Vogt");
  await world("setRole", other, `${username}-lena`, "MEMBER");
  await signIn(page, username, "/accounts");
  await expect(row(page, "Ravi Kumar")).toBeVisible();
  await expect(row(page, "Lena Vogt")).toHaveCount(0);
  await expect(page.getByText("@example.com")).toHaveCount(0);
  await page.goto(`/accounts/${ravi}`);
  await expect(page.getByText("Only platform administrators can suspend an account.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Suspend/ })).toHaveCount(0);
  await expect(page.getByText("Contacts")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Riverside Club" })).toBeVisible();
  await page.goto(`/accounts/${lena}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("finds a group, suspends it with a reason and reinstates it", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  await world("register", `${username}-ravi`, "Ravi Kumar");
  await world("setRole", organizationId, `${username}-ravi`, "MEMBER");
  await world("register", `${username}-lena`, "Lena Vogt");
  const hikers = await world("addGroup", "Weekend Hikers", [`${username}-ravi`, `${username}-lena`], organizationId);
  await world("addGroup", "Book Club", [`${username}-ravi`], organizationId);
  const foreign = await world("addGroup", "Not ours", [`${username}-lena`]);
  await signIn(page, username, "/groups");
  await expect(page.getByRole("row")).toHaveCount(3);
  await page.getByLabel("Name", { exact: true }).fill("hik");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(row(page, "Book Club")).toHaveCount(0);
  await page.getByRole("link", { name: "Weekend Hikers" }).click();
  await expect(row(page, "Ravi Kumar")).toContainText("Owner");
  // Lena is no member of the organization, so there is no name and no way to the account.
  await expect(row(page, /Account [0-9a-f]{8}/).getByRole("link")).toHaveCount(0);

  await page.getByRole("button", { name: "Suspend this group" }).click();
  await expect(dialog(page)).toContainText("settle their own debts");
  await reason(page).fill("Spam");
  await page.getByRole("button", { name: "Suspend now" }).click();
  await expect(page.getByText("Weekend Hikers was suspended.")).toBeFocused();
  expect((await world("groupOf", hikers)).status).toBe("GROUP_STATUS_SUSPENDED");
  await page.getByRole("button", { name: "Reinstate this group" }).click();
  await reason(page).fill("Cleaned up");
  await page.getByRole("button", { name: "Reinstate now" }).click();
  await expect(page.getByText("Weekend Hikers was reinstated.")).toBeVisible();
  await page.goto(`/groups/${foreign}`);
  await expect(page.getByRole("heading", { name: "You may not do this" })).toBeVisible();
});

test("a group that its owner closed meanwhile is explained, and then offers nothing", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  const groupId = await world("addGroup", "Weekend Hikers", [username]);
  await signIn(page, username, `/groups/${groupId}`);
  await page.getByRole("button", { name: "Suspend this group" }).click();
  await reason(page).fill("Spam");
  await world("setGroupStatus", groupId, "GROUP_STATUS_CLOSED");
  await page.getByRole("button", { name: "Suspend now" }).click();
  await expect(page.getByText("This group was closed for good. Nothing can be changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Suspend this group" })).toHaveCount(0);
  await page.goto("/groups?status=GROUP_STATUS_ACTIVE");
  await expect(page.getByText("No group fits this search.")).toBeVisible();
});

test("the overview counts what there is, and somebody can be suspended from the list", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await world("register", `${username}-ravi`, "Ravi Kumar");
  const groupId = await world("addGroup", "Weekend Hikers", [`${username}-ravi`]);
  await world("addReport", `${username}-ravi`, groupId, "GROUP", { category: "SPAM" });
  await signIn(page, username);
  for (const number of ["1 report to review", "1 active group", "2 active users", "0 users suspended"]) await expect(page.getByRole("link", { name: number })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the report about Weekend Hikers" })).toBeVisible();

  await page.getByRole("link", { name: "2 active users" }).click();
  await expect(page.getByRole("button", { name: /^Suspend Priya Shah/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Suspend Ravi Kumar" }).click();
  await reason(page).fill("Threats");
  await page.getByRole("button", { name: "Suspend now" }).click();
  await expect(page.getByText("Ravi Kumar was suspended.")).toBeFocused();
  await expect(row(page, "Ravi Kumar")).toHaveCount(0); // Only active ones are shown.
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("link", { name: "1 user suspended" })).toBeVisible();

  await page.getByRole("button", { name: "Narrow menu" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Narrow menu", pressed: true })).toBeVisible();
  expect((await page.locator("header").boundingBox())?.width).toBe(72);
});
