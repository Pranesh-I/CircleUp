import type { Page } from "@playwright/test";
import { expect, gateway, signIn, submitLogin, test } from "./fixtures";

const remove = (page: Page) => page.getByRole("button", { name: "Delete my account" });
const word = (page: Page) => page.getByLabel("Type DELETE to confirm");
const isActive = async (username: string) => (await gateway("accountStatus", username)) === "ACCOUNT_STATUS_ACTIVE";

test("deletes the account, signs out, and does not let the person back in", async ({ page, username, context }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile");
  await page.getByRole("link", { name: "Delete account" }).click();
  await expect(page.getByRole("heading", { name: "Delete your account" })).toBeVisible();
  await expect(page.getByText("All photos you shared, in every group")).toBeVisible();

  await word(page).fill("DELETE");
  await remove(page).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("status")).toContainText("Your account is deleted");
  expect(await context.cookies()).toEqual([]);
  expect(await isActive(username)).toBe(false);

  await page.goto("/groups");
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await submitLogin(page, username);
  await expect(page.getByRole("heading", { name: "This account is not active" })).toBeVisible();
});

test("does nothing without the word, or after cancelling", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile/delete");
  for (const wrong of ["", "delete", "yes"]) {
    await word(page).fill(wrong);
    await remove(page).click();
    await expect(page.getByText("Type DELETE in capital letters.")).toBeVisible();
  }
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  expect(await isActive(username)).toBe(true);
});

test("says when it failed, and works at the next attempt", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("failNext", username, "deleteMyAccount", { status: 503, reason: "UNAVAILABLE" });
  await signIn(page, username, "/profile/delete");
  await word(page).fill("DELETE");
  await remove(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  expect(await isActive(username)).toBe(true);
  await remove(page).click();
  await expect(page.getByRole("status")).toContainText("Your account is deleted");
});

test("an answer that got lost does not hide that the account is gone", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("failNext", username, "deleteMyAccount", { status: 503, reason: "UNAVAILABLE", afterCommit: true });
  await signIn(page, username, "/profile/delete");
  await word(page).fill("DELETE");
  await remove(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await remove(page).click();
  await expect(page.getByRole("heading", { name: "This account is not active" })).toBeVisible();
});

test("offers to sign out again when only that failed", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile/delete");
  await page.route("**/auth/logout", (route) => route.abort(), { times: 1 });
  await word(page).fill("DELETE");
  await remove(page).click();
  await expect(page.getByText("we could not sign you out in this browser")).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("status")).toContainText("Your account is deleted");
});
