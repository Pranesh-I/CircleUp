import type { Page } from "@playwright/test";
import { expect, gateway, signIn, test } from "./fixtures";

const button = (page: Page, name: string) => page.getByRole("button", { name });
const mine = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).getByText("Member", { exact: true });

test("joins one organization and declines another", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("inviteToFurtherOrganization", username, "Chess club");
  await gateway("inviteToFurtherOrganization", username, "Choir");
  await signIn(page, username, "/profile");
  await button(page, "Join Chess club").click();
  await expect(page.getByText("You are now a member of Chess club.")).toBeVisible();
  await expect(mine(page, "Chess club")).toBeVisible();
  await expect(button(page, "Join Chess club")).toHaveCount(0);

  await button(page, "Decline the invitation of Choir").click();
  await expect(page.getByText("You declined the invitation of Choir.")).toBeVisible();
  await expect(button(page, "Join Choir")).toHaveCount(0);
  await page.reload();
  await expect(mine(page, "Chess club")).toBeVisible();
  await expect(page.getByText("Choir")).toHaveCount(0);
});

test("leaves an organization after asking", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile");
  await button(page, "Leave Riverside Club").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Your account and your groups stay.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(mine(page, "Riverside Club")).toBeVisible();

  await button(page, "Leave Riverside Club").click();
  await dialog.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByText("You left Riverside Club.")).toBeVisible();
  await expect(page.getByText("You do not belong to an organization.")).toBeVisible();
});

test("the only administrator cannot leave, and reads why", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("makeOrganizationAdmin", username);
  await signIn(page, username, "/profile");
  await button(page, "Leave Riverside Club").click();
  await page.getByRole("dialog").getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("You are the only administrator.");
});

test("a lost connection or answer loses nothing", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("inviteToFurtherOrganization", username, "Chess club");
  await signIn(page, username, "/profile");
  await page.route("**/api/v1/organization-invitations/accept", (route) => route.abort(), { times: 1 });
  await button(page, "Join Chess club").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("could not reach CircleUp");
  await gateway("failNext", username, "acceptOrganizationInvitation", { status: 422, reason: "AGE_NOT_ELIGIBLE" });
  await button(page, "Join Chess club").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("age requirement of this organization");
  await button(page, "Join Chess club").click();
  await expect(mine(page, "Chess club")).toBeVisible();

  // The person has left, but the answer never came. The next attempt is no failure.
  await gateway("failNext", username, "leaveOrganization", { status: 503, reason: "UNAVAILABLE", afterCommit: true });
  await button(page, "Leave Chess club").click();
  await page.getByRole("dialog").getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Leave" }).click();
  await expect(page.getByText("You left Chess club.")).toBeVisible();
});

test("the profile works without the invitations", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  for (let i = 0; i < 2; i += 1) await gateway("failNext", username, "listMyOrganizationInvitations", { status: 503, reason: "UNAVAILABLE" });
  await signIn(page, username, "/profile");
  await expect(page.getByText("Invitations are temporarily unavailable.")).toBeVisible();
  await expect(mine(page, "Riverside Club")).toBeVisible();
});
