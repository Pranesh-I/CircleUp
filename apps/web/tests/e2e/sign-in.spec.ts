import { TOKEN_START } from "../fakes/jwt.ts";
import { expect, gateway, signIn, submitLogin, test } from "./fixtures";

test("signs in, returns to the requested page and hides the tokens", async ({ page, username, context }) => {
  await gateway("register", username);
  await signIn(page, username, "/profile");
  await expect(page).toHaveURL("/profile");

  const cookies = await context.cookies("http://localhost:3100");
  expect(cookies.map((c) => c.name)).toEqual(["circleup_session"]);
  expect(cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  expect(await page.evaluate(() => document.cookie)).toBe("");
  expect(await page.content()).not.toContain(TOKEN_START);
});

test("explains a cancelled sign-in and lets the person try again", async ({ page, username }) => {
  await gateway("register", username);
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "cancelled" })).toBeVisible();
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await submitLogin(page, username);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Your groups" })).toBeVisible();
});

test("asks for sign-in on every member page", async ({ page }) => {
  for (const path of ["/groups", "/profile"]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/signin?returnTo=${encodeURIComponent(path)}`);
  }
});
