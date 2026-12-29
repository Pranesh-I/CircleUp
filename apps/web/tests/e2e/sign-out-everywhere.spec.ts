import type { Page } from "@playwright/test";
import { expect, gateway, signIn, submitLogin, test } from "./fixtures";

const open = (page: Page) => page.getByRole("button", { name: "Sign out on all devices" }).click();
const confirm = (page: Page) => page.getByRole("button", { name: "Sign out everywhere" });
const calls = async (username: string) => (await gateway("sent", username, "revokeMySessions"));

test("signs out in this browser and in another one, and lets the person back in", async ({ page, username, browser }) => {
  await gateway("register", username, "Asha");
  const other = await (await browser.newContext()).newPage();
  await signIn(other, username, "/profile");
  await signIn(page, username, "/profile");

  await open(page);
  await confirm(page).click();
  await expect(page).toHaveURL("/");
  expect(await page.context().cookies()).toEqual([]);
  await other.reload();
  await expect(other).toHaveURL(/\/signin\?reason=expired/);
  await other.context().close();

  await page.goto("/profile");
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await submitLogin(page, username);
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
});

test("does nothing after cancelling", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile");
  await open(page);
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(confirm(page)).toBeHidden();
  expect(await calls(username)).toBe(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
});

test("keeps the person signed in when it failed, and works at the next attempt", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("failNext", username, "revokeMySessions", { status: 503, reason: "UNAVAILABLE" });
  await signIn(page, username, "/profile");
  await open(page);
  await confirm(page).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("temporarily unavailable");
  await page.route("**/api/v1/me/sessions/revoke", (route) => route.abort(), { times: 1 });
  await confirm(page).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("could not reach CircleUp");
  await confirm(page).click();
  await expect(page).toHaveURL("/");
});

test("offers to sign out here again when only that failed", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile");
  await page.route("**/auth/logout", (route) => route.abort(), { times: 1 });
  await open(page);
  await confirm(page).click();
  await expect(page.getByText("we could not sign you out in this browser")).toBeVisible();
  await page.getByRole("button", { name: "Sign out here" }).click();
  await expect(page).toHaveURL("/");
});

test("an answer that got lost does no harm", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("failNext", username, "revokeMySessions", { status: 503, reason: "UNAVAILABLE", afterCommit: true });
  await signIn(page, username, "/profile");
  await open(page);
  await confirm(page).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("temporarily unavailable");
  await confirm(page).click();
  await expect(page).toHaveURL("/");
});
