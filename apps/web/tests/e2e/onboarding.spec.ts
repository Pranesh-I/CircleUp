import type { Page } from "@playwright/test";
import { expect, gateway, signIn, submitLogin, test } from "./fixtures";

async function fill(page: Page, name: string, dateOfBirth: string) {
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Date of birth").fill(dateOfBirth);
}
const activate = (page: Page) => page.getByRole("button", { name: "Activate my account" }).click();

test("anybody signs in, registers without a code and reaches the profile", async ({ page, username }) => {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));

  await page.goto("/onboarding");
  await page.getByRole("link", { name: "Sign in to continue" }).click();
  await submitLogin(page, username);

  await expect(page.getByLabel(/code/i)).toHaveCount(0);
  await fill(page, "Asha", "1990-02-28");
  await activate(page);
  await expect(page.getByRole("heading", { name: "Welcome, Asha" })).toBeVisible();

  await page.getByRole("link", { name: "Review your profile" }).click();
  await expect(page.getByLabel("Display name")).toHaveValue("Asha");
  await expect(page.getByRole("heading", { name: "Age" })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("1990");
  await expect(page.locator("body")).not.toContainText(/organi[sz]ation/i);
  expect(urls.filter((url) => url.includes("1990"))).toEqual([]);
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
  await gateway("failNext", username, "registerAccount", { status: 403, reason: "CONTACT_NOT_VERIFIED" });
  await activate(page);
  await expect(page.getByRole("alert").filter({ hasText: "not verified yet" })).toBeVisible();
  await gateway("failNext", username, "registerAccount", { status: 409, reason: "ALREADY_EXISTS" });
  await activate(page);
  await expect(page.getByRole("alert").filter({ hasText: "already an account with this email address" })).toBeVisible();

  await page.getByLabel("Date of birth").fill(`${new Date().getUTCFullYear() - 10}-01-01`);
  await activate(page);
  await expect(page.getByLabel("Date of birth")).toHaveAccessibleDescription(/age requirement/);
  await expect(page.getByLabel("Display name")).toHaveValue("Asha");
});

test("a lost answer does not break registration", async ({ page, username }) => {
  await signIn(page, username, "/profile");
  await gateway("failNext", username, "registerAccount", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await fill(page, "Asha", "1990-02-28");
  await activate(page);
  await expect(page.getByRole("alert").filter({ hasText: "took too long" })).toBeVisible();
  await activate(page);
  await expect(page.getByRole("heading", { name: "Welcome, Asha" })).toBeVisible();
});

test("changes the name and verifies a further email address, but takes no phone number", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile");
  await page.getByLabel("Display name").fill("Asha K");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Your name was saved.")).toBeVisible();

  const address = page.getByLabel("Add an email address");
  await address.fill("+91 98765 43210");
  await page.getByRole("button", { name: "Add and ask for a code" }).click();
  await expect(address).toHaveAccessibleDescription(/Enter an email address/);
  await address.fill("asha.work@example.com");
  await page.getByRole("button", { name: "Add and ask for a code" }).click();

  const code = page.getByLabel("Code for asha.work@example.com");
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
