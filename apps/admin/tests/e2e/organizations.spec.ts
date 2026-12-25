import type { Page } from "@playwright/test";
import { expect, gateway, organizationAdmin, platformAdmin, signIn, test } from "./fixtures";

const row = (page: Page, name: string | RegExp) => page.getByRole("row").filter({ hasText: name });
const dialog = (page: Page) => page.getByRole("dialog");

test("a platform administrator creates an organization, invites somebody and appoints its administrator", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await world("register", `${username}-asha`, "Asha Rao");
  await signIn(page, username, "/organizations");
  await expect(page.getByText("There is no organization yet.")).toBeVisible();
  await page.getByRole("link", { name: "New organization" }).click();
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await expect(page.getByText("Enter a name.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Riverside Club");
  await page.getByLabel("Region").fill("in-ka");
  await expect(page.getByText("India (IN-KA)")).toBeVisible();
  await page.getByRole("button", { name: "Create organization" }).click();

  await expect(page.getByRole("heading", { name: "Invitations to Riverside Club" })).toBeVisible();
  await expect(page.getByText("Only administrators of this organization can see and withdraw its invitations.")).toBeVisible();
  await page.getByLabel("Email address").fill("asha");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Enter an email address such as name@example.com.")).toBeVisible();
  await page.getByLabel("Email address").fill("asha@example.com");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("The invitation to asha@example.com was sent.")).toBeFocused();
  await expect(page.getByLabel("Email address")).toHaveValue("");

  // Asha accepts in the member app.
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await world("setRole", id, `${username}-asha`, "MEMBER");
  await page.getByRole("link", { name: "Riverside Club", exact: true }).click();
  await expect(page.getByText("You are not an administrator of this organization.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Asha Rao" })).toHaveCount(0);
  await page.getByRole("button", { name: "Make Asha Rao an administrator" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("First administrator");
  await dialog(page).getByRole("button", { name: "Make administrator" }).click();
  await expect(page.getByText("Asha Rao is now an administrator.")).toBeFocused();
  await expect(row(page, "Asha Rao")).toContainText("Administrator");
  expect(await world("auditLog")).toMatchObject([{ operation: "AUDIT_OPERATION_ORGANIZATION_ADMIN_APPOINTED", reason: "First administrator" }]);
});

test("its administrator changes roles, removes members and renames it", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  await world("register", `${username}-ravi`, "Ravi Kumar");
  await world("setRole", organizationId, `${username}-ravi`, "MEMBER");
  await signIn(page, username, `/organizations/${organizationId}`);
  // The only administrator cannot step down.
  await page.getByRole("button", { name: "Stop being an administrator" }).click();
  await dialog(page).getByRole("button", { name: "Stop being an administrator" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Make somebody else an administrator first.");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Make Ravi Kumar an administrator" }).click();
  await expect(page.getByRole("textbox", { name: "Reason" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Make administrator" }).click();
  await expect(row(page, "Ravi Kumar")).toContainText("Administrator");
  await page.getByRole("button", { name: "Make Ravi Kumar an ordinary member" }).click();
  await dialog(page).getByRole("button", { name: "Make member" }).click();
  await expect(page.getByText("Ravi Kumar is now an ordinary member.")).toBeVisible();
  await page.getByRole("button", { name: "Make Ravi Kumar an administrator" }).click(); // The button works a second time.
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Remove Ravi Kumar" }).click();
  await expect(dialog(page)).toContainText("The account and its groups stay.");
  await dialog(page).getByRole("button", { name: "Remove now" }).click();
  await expect(page.getByText("Ravi Kumar is no longer a member.")).toBeFocused();
  await expect(row(page, "Ravi Kumar")).toHaveCount(0);

  await page.getByLabel("Name of the organization").fill("Riverside Rowing Club");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { name: "Riverside Rowing Club" })).toBeVisible();
});

test("an administrator who leaves loses access at once", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  await world("register", `${username}-ravi`, "Ravi Kumar");
  await world("setRole", organizationId, `${username}-ravi`, "ADMIN");
  await signIn(page, username, `/organizations/${organizationId}`);
  await page.getByRole("button", { name: "Remove yourself" }).click();
  await expect(dialog(page)).toContainText("Your membership and your administrator role end at once.");
  await dialog(page).getByRole("button", { name: "Leave now" }).click();
  await expect(page).toHaveURL("/no-access");
});

test("invitations are listed by status and can be withdrawn, and an unsent one says so", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  await signIn(page, username, `/organizations/${organizationId}/invitations`);
  await expect(page.getByText("There is no invitation with this status.")).toBeVisible();
  await page.getByLabel("Send it by").selectOption("Text message");
  await page.getByLabel("Phone number").fill("+91 98765 43210");
  await gateway("failNext", username, "createOrganizationInvitation", { status: 503, reason: "UNAVAILABLE" });
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The invitation could not be sent." })).toBeVisible();
  await expect(page.getByLabel("Phone number")).toHaveValue("+91 98765 43210");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(row(page, "+91***10")).toContainText("Waiting for an answer");

  await page.getByRole("button", { name: "Withdraw the invitation to +91***10" }).click();
  await dialog(page).getByRole("button", { name: "Withdraw now" }).click();
  await expect(page.getByText("The invitation to +91***10 was withdrawn.")).toBeFocused();
  await expect(page.getByText("There is no invitation with this status.")).toBeVisible();
  await page.getByLabel("Status").selectOption("Withdrawn");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(row(page, "+91***10")).toContainText("Withdrawn");
  await expect(page.getByRole("button", { name: /^Withdraw/ })).toHaveCount(0);
});

test("the server refuses other organizations, and only the platform creates new ones", async ({ page, username, world }) => {
  await organizationAdmin(world, username, "Riverside Club");
  const member = await world("addOrganization", "Hill School");
  await world("setRole", member, username, "MEMBER");
  const other = await world("addOrganization", "Lake Rowers");
  await signIn(page, username, "/organizations");
  await expect(page.getByRole("row")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "New organization" })).toHaveCount(0);
  for (const path of ["/organizations/new", `/organizations/${member}`, `/organizations/${member}/invitations`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "You may not do this" }), path).toBeVisible();
  }
  await page.goto(`/organizations/${other}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
