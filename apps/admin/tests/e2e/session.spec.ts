import { expect, gateway, isReady, platformAdmin, signIn, test } from "./fixtures";

const start = "Hello, Priya Shah";

test("signs out here and at the provider", async ({ page, username, context, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: start })).toBeVisible();
  const [cookie] = await context.cookies();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(await context.cookies()).toEqual([]);

  // The old cookie is worthless, and the back button shows nothing.
  await context.addCookies([cookie!]);
  await page.goto("/start");
  await expect(page).toHaveURL(/\/signin/);
  await context.clearCookies();
  await page.goBack();
  await expect(page.getByRole("heading", { name: start })).toBeHidden();
});

test("refreshes the token without the person noticing", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await gateway("setTokenLifetime", username, 5);
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: start })).toBeVisible();
  await gateway("rejectCurrentToken", username);
  await page.reload();
  await expect(page.getByRole("heading", { name: start })).toBeVisible();
});

test("asks to sign in again when the session cannot be refreshed", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: start })).toBeVisible();
  await gateway("rejectCurrentToken", username);
  await gateway("failRefresh", username, "invalid_grant");
  await page.reload();
  await expect(page).toHaveURL("/signin?reason=expired&returnTo=%2Fstart");
  await expect(page.getByRole("status")).toContainText("Your session ended");
});

test("offers another attempt when the API is unavailable", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  for (let i = 0; i < 2; i += 1) await gateway("failNext", username, "getMyAccount", { status: 503, reason: "UNAVAILABLE" });
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: start })).toBeVisible();
});

test("an unknown address says so", async ({ page, username, world }) => {
  expect((await page.goto("/nowhere"))!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await platformAdmin(world, username);
  await signIn(page, username);
});

test("below 1024 px the menu is behind a button", async ({ page, username, world }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await platformAdmin(world, username);
  await page.goto("/start");
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Sign in" }).click();
  const menu = page.getByRole("button", { name: "Menu" });
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await isReady(page);
});
