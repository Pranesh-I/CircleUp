import type { Page } from "@playwright/test";
import { expect, gateway, signIn, submitLogin, test } from "./fixtures";

async function fill(page: Page, name: string, dateOfBirth: string) {
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Date of birth").fill(dateOfBirth);
}
const activate = (page: Page) => page.getByRole("button", { name: "Activate my account" }).click();

test("an invited person signs in, registers and reaches the profile", async ({ page, username }) => {
  const token = await gateway("inviteToOrganization");
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));

  await page.goto(`/onboarding#${token}`);
  await expect(page).toHaveURL("/onboarding");
  await page.getByRole("link", { name: "Sign in to continue" }).click();
  await submitLogin(page, username);

  await expect(page.getByLabel("Invitation code")).toHaveValue(token);
  await fill(page, "Asha", "1990-02-28");
  await activate(page);
  await expect(page.getByRole("heading", { name: "Welcome, Asha" })).toBeVisible();

  await page.getByRole("link", { name: "Review your profile" }).click();
  await expect(page.getByLabel("Display name")).toHaveValue("Asha");
  await expect(page.getByText("Riverside Club", { exact: true })).toBeVisible();
  await expect(page.getByText("has not verified it")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("1990");
  // The invitation and the birth date were never part of a URL that reached a server.
  const sent = urls.map((url) => url.split("#")[0]!);
  expect(sent.filter((url) => url.includes(token) || url.includes("1990"))).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test("every member page leads an unregistered person to onboarding", async ({ page, username }) => {
  await signIn(page, username, "/profile");
  await expect(page).toHaveURL("/onboarding");
});

test("shows what to correct and keeps what was typed", async ({ page, username }) => {
  await signIn(page, username, "/profile");
  await activate(page);
  await expect(page.getByLabel("Display name")).toBeFocused();
  await expect(page.getByText("Enter your date of birth.")).toBeVisible();

  await fill(page, "Asha", "1990-02-28");
  await page.getByLabel("Invitation code").fill("made-up");
  await activate(page);
  await expect(page.getByLabel("Invitation code")).toHaveAccessibleDescription(/not valid/);

  await page.getByLabel("Invitation code").fill(await gateway("inviteToOrganization", "expired"));
  await activate(page);
  await expect(page.getByLabel("Invitation code")).toHaveAccessibleDescription(/expired/);

  await gateway("failNext", username, "registerAccount", { status: 403, reason: "CONTACT_NOT_VERIFIED" });
  await page.getByLabel("Invitation code").fill(await gateway("inviteToOrganization"));
  await activate(page);
  await expect(page.getByLabel("Invitation code")).toHaveAccessibleDescription(/sent to a different email address/);

  await page.getByLabel("Invitation code").fill(await gateway("inviteToOrganization"));
  await page.getByLabel("Date of birth").fill(`${new Date().getUTCFullYear() - 10}-01-01`);
  await activate(page);
  await expect(page.getByLabel("Date of birth")).toHaveAccessibleDescription(/age requirement/);
  await expect(page.getByLabel("Display name")).toHaveValue("Asha");
});

test("a lost answer does not break registration", async ({ page, username }) => {
  await signIn(page, username, "/profile");
  await gateway("failNext", username, "registerAccount", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await fill(page, "Asha", "1990-02-28");
  await page.getByLabel("Invitation code").fill(await gateway("inviteToOrganization"));
  await activate(page);
  await expect(page.getByRole("alert").filter({ hasText: "took too long" })).toBeVisible();
  await activate(page);
  await expect(page.getByRole("heading", { name: "Welcome, Asha" })).toBeVisible();
});

test("changes the name and verifies a phone number", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile");
  await page.getByLabel("Display name").fill("Asha K");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Your name was saved.")).toBeVisible();

  const address = page.getByLabel("Add an email address or phone number");
  await address.fill("98765");
  await page.getByRole("button", { name: "Add and ask for a code" }).click();
  await expect(address).toHaveAccessibleDescription(/country code/);
  await address.fill("+91 98765 43210");
  await page.getByRole("button", { name: "Add and ask for a code" }).click();

  const code = page.getByLabel("Code for +919876543210");
  await expect(page.getByText("We asked for a code. If none arrives")).toBeVisible();
  await code.fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText("The code is wrong or has expired")).toBeVisible();
  await code.fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(code).toBeHidden();
  await page.reload();
  await expect(page.getByText("Not verified", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Display name")).toHaveValue("Asha K");
});

test("a suspended person gets an explanation and can sign out", async ({ page, username }) => {
  await gateway("register", username);
  await gateway("setAccountStatus", username, "ACCOUNT_STATUS_SUSPENDED");
  await signIn(page, username, "/groups");
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "This account is not active" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});
