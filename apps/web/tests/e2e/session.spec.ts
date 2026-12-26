import { expect, gateway, signIn, test } from "./fixtures";

test("signs out here and at the provider", async ({ page, username, context }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/profile");
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  const [cookie] = await context.cookies();

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(await context.cookies()).toEqual([]);

  // The old cookie is worthless, and the back button shows nothing.
  await context.addCookies([cookie!]);
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/signin/);
  await context.clearCookies();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeHidden();
});

test("refreshes the token without the person noticing", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("setTokenLifetime", username, 5);
  await signIn(page, username, "/profile");
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  await gateway("rejectCurrentToken", username);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
});

test("asks to sign in again when the session cannot be refreshed", async ({ page, username }) => {
  await gateway("register", username);
  await signIn(page, username, "/profile");
  await expect(page).toHaveURL("/profile");
  await gateway("rejectCurrentToken", username);
  await gateway("failRefresh", username, "invalid_grant");
  await page.reload();
  await expect(page).toHaveURL("/signin?reason=expired&returnTo=%2Fprofile");
  await expect(page.getByRole("status")).toContainText("Your session ended");
});

test("offers another attempt when the API is unavailable", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  const down = { status: 503, reason: "UNAVAILABLE" };
  for (let i = 0; i < 2; i += 1) await gateway("failNext", username, "getMyAccount", down);
  await signIn(page, username, "/profile");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
});
