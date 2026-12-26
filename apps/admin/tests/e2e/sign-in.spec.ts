import { TOKEN_START } from "../fakes/jwt.ts";
import { expect, organizationAdmin, platformAdmin, signIn, submitLogin, test } from "./fixtures";

test("signs in, returns to the requested page and hides the tokens", async ({ page, username, context, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username, "/start");
  await expect(page).toHaveURL("/start");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // Its own name: the member app on another port of localhost gets the same cookies.
  const cookies = await context.cookies("http://localhost:3210");
  expect(cookies.map((c) => c.name)).toEqual(["circleup_admin_session"]);
  expect(cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  expect(await page.evaluate(() => document.cookie)).toBe("");
  expect(await page.content()).not.toContain(TOKEN_START);
});

test("a session of the member app is none here, and both can be signed in", async ({ page, username, context, world }) => {
  await platformAdmin(world, username);
  const other = { name: "circleup_session", value: "of-the-member-app", domain: "localhost", path: "/" };
  await context.addCookies([other]);
  await signIn(page, username);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect((await context.cookies()).map((c) => [c.name, c.value])).toEqual([[other.name, other.value]]);
});

test("says what an administrator of an organization administers, and names no other", async ({ page, username, world }) => {
  await organizationAdmin(world, username, "Riverside Club");
  const other = await world("addOrganization", "Hill School");
  await world("setRole", other, username, "MEMBER");
  await signIn(page, username);
  await expect(page.getByText("You are an administrator of an organization.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Riverside Club" })).toBeVisible();
  await expect(page.getByText("Hill School")).toHaveCount(0);
  await expect(page.getByText("CircleUp as a whole")).toHaveCount(0);
});

test("explains a cancelled sign-in and lets the person try again", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "cancelled" })).toBeVisible();
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await submitLogin(page, username);
  await expect(page).toHaveURL("/start");
});

test("somebody without the role is told so, sees no menu and can use another account", async ({ page, username, world }) => {
  await world("register", username, "Ravi Kumar");
  await world("setRole", await world("addOrganization", "Riverside Club"), username, "MEMBER");
  await signIn(page, username);
  await expect(page).toHaveURL("/no-access");
  await expect(page.getByRole("heading", { name: "You are no administrator" })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/"); // Otherwise the next page and the sign-out would race.
  await platformAdmin(world, `${username}-other`);
  await signIn(page, `${username}-other`);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
});

test("a sign-in without an account, and an account that is not active, do not come in", async ({ page, username, browser, world }) => {
  await signIn(page, username);
  await expect(page.getByText("This sign-in has no CircleUp account.")).toBeVisible();

  const suspended = `${username}-suspended`;
  await platformAdmin(world, suspended);
  await world("setAccountStatus", suspended, "ACCOUNT_STATUS_SUSPENDED");
  const second = await (await browser.newContext()).newPage();
  await signIn(second, suspended);
  await expect(second.getByRole("heading", { name: "This account is not active" })).toBeVisible();
  await second.context().close();
});

test("losing the role ends the access with the next page", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await world("setPlatformAdmin", username, false);
  await page.reload();
  await expect(page).toHaveURL("/no-access");
  await world("setPlatformAdmin", username, true);
  await page.reload();
  await expect(page).toHaveURL("/start");
});

test("asks for sign-in on every page", async ({ page }) => {
  for (const path of ["/start", "/rules?region=IN", "/rules/edit?region=IN"]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/signin?returnTo=${encodeURIComponent(path)}`);
  }
  await page.goto("/no-access");
  await expect(page).toHaveURL(/\/signin/);
});
