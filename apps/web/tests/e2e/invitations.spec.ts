import { expect, gateway, signIn, submitLogin, test } from "./fixtures";

/** An owner with a group, and the link's token. */
async function invited(username: string, options: { address?: string; expired?: boolean } = {}) {
  const owner = `${username}-owner`;
  await gateway("register", owner, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [owner]);
  return { owner, groupId, token: await gateway("inviteToGroup", groupId, options) };
}

test("someone new opens a link, signs in, registers and joins", async ({ page, username }) => {
  const { groupId, token } = await invited(username);
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url().split("#")[0]!));
  const failures: string[] = [];
  page.on("response", (response) => { if (response.status() >= 400) failures.push(response.url()); });
  await page.goto(`/invite#${token}`);
  await expect(page).toHaveURL("/invite");
  await page.getByRole("link", { name: "Sign in to continue" }).click();
  await submitLogin(page, username);
  await page.getByRole("link", { name: "Set up my account" }).click();

  await page.getByLabel("Display name").fill("Asha");
  await page.getByLabel("Date of birth").fill("1990-02-28");
  await page.getByLabel("Invitation code").fill(await gateway("inviteToOrganization"));
  await page.getByRole("button", { name: "Activate my account" }).click();
  await page.getByRole("link", { name: "Continue to your group invitation" }).click();

  await expect(page.getByRole("heading", { name: "Join Weekend hikers?" })).toBeVisible();
  await expect(page.getByText("Ravi invited you. The group has 1 member.")).toBeVisible();
  await page.getByRole("button", { name: "Join Weekend hikers" }).click();

  await expect(page).toHaveURL(`/groups/${groupId}`);
  const members = page.getByRole("main").getByRole("listitem");
  await expect(members).toHaveCount(2);
  await expect(members.filter({ hasText: "Ravi" })).toContainText("Owner");
  await expect(members.filter({ hasText: "Asha (you)" })).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^(Group settings|Create an invitation)$/ })).toBeHidden();
  expect(urls.filter((url) => url.includes(token))).toEqual([]);
  expect(failures).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test("declines a link", async ({ page, username }) => {
  await gateway("register", username);
  const { groupId, token } = await invited(username);
  await signIn(page, username, "/profile");
  await page.goto(`/invite#${token}`);
  await page.getByRole("button", { name: "Decline the invitation" }).click();
  await expect(page.getByRole("heading", { name: "Invitation declined" })).toBeVisible();
  await page.goto(`/groups/${groupId}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("explains invitations that cannot be used", async ({ page, username }) => {
  await gateway("register", username);
  const { token } = await invited(username, { expired: true });
  await signIn(page, username, "/profile");
  await expect(page).toHaveURL("/profile");
  await page.goto(`/invite#${token}`);
  await expect(page.getByRole("alert").filter({ hasText: "has expired" })).toBeVisible();
  // A second link in the same tab replaces the first.
  await page.goto("/invite#made-up");
  await expect(page.getByRole("alert").filter({ hasText: "not valid" })).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/profile");
  await page.goto("/invite");
  await expect(page.getByRole("heading", { name: "No invitation found" })).toBeVisible();
});

for (const { reason, text } of [
  { reason: "GROUP_FULL", text: "This group is full." },
  { reason: "AGE_NOT_ELIGIBLE", text: "You do not meet the age requirement." },
  { reason: "CONTACT_NOT_VERIFIED", text: "Verify your email or phone number first." },
  { reason: "GROUP_NOT_ACTIVE", text: "This group is not accepting changes right now." },
]) {
  test(`explains a refusal to join: ${reason}`, async ({ page, username }) => {
    await gateway("register", username);
    const { token } = await invited(username);
    await signIn(page, username, "/profile");
    await expect(page).toHaveURL("/profile");
    await gateway("failNext", username, "acceptInvitation", { status: 422, reason });
    await page.goto(`/invite#${token}`);
    await page.getByRole("button", { name: "Join Weekend hikers" }).click();
    await expect(page.getByRole("alert").filter({ hasText: text })).toBeVisible();
    await expect(page.getByRole("link", { name: "Verify in your profile" })).toHaveCount(reason === "CONTACT_NOT_VERIFIED" ? 1 : 0);
    // The refusal can be temporary, so another attempt stays possible.
    await page.getByRole("button", { name: "Join Weekend hikers" }).click();
    await expect(page.getByRole("heading", { name: "Weekend hikers", exact: true })).toBeVisible();
  });
}

test("answers invitations that were sent to a verified address", async ({ page, username }) => {
  await gateway("register", username);
  await invited(username, { address: `${username}@example.com` });
  await signIn(page, username, "/groups");
  await expect(page.getByRole("heading", { name: "Invitations for you" })).toBeVisible();
  await expect(page.getByText("From Ravi.")).toBeVisible();
  await page.getByRole("button", { name: "Join Weekend hikers" }).click();
  await expect(page.getByRole("heading", { name: "Weekend hikers", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("link", { name: "See all groups" }).click();
  await expect(page.getByRole("link", { name: "Weekend hikers" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Invitations for you" })).toBeHidden();
});

test("shows people without a name as unknown, not as an error", async ({ page, username }) => {
  const friend = `${username}-friend`;
  await gateway("register", username, "Asha");
  await gateway("register", friend, "Meera");
  const { owner } = await invited(username);
  const groupId = await gateway("createGroup", "Book club", [owner, username, friend]);
  await gateway("hideProfile", friend);
  await signIn(page, username, `/groups/${groupId}`);
  const members = page.getByRole("main").getByRole("listitem");
  await expect(members.filter({ hasText: "Unknown member" })).toHaveCount(1);
  await expect(members.filter({ hasText: "Ravi" })).toHaveCount(1);
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);

  // Even with no names at all, the group stays usable.
  for (let i = 0; i < 2; i += 1) await gateway("failNext", username, "batchGetProfiles", { status: 503, reason: "UNAVAILABLE" });
  await page.reload();
  await expect(page.getByText("Names are temporarily unavailable.")).toBeVisible();
  await expect(members.filter({ hasText: "Unknown member" })).toHaveCount(2);
  await expect(members.filter({ hasText: "Asha (you)" })).toHaveCount(1);
});

test("does not say whether someone else's group exists", async ({ page, username }) => {
  await gateway("register", username);
  const { groupId } = await invited(username);
  await signIn(page, username, `/groups/${groupId}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto("/groups/does-not-exist");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("a used link does not admit a second person", async ({ page, username }) => {
  await gateway("register", username);
  const { token } = await invited(username);
  await signIn(page, username, "/profile");
  await expect(page).toHaveURL("/profile");
  await page.goto(`/invite#${token}`);
  await page.getByRole("button", { name: "Join Weekend hikers" }).click();
  await expect(page.getByRole("heading", { name: "Weekend hikers", exact: true })).toBeVisible();

  const second = `${username}-second`;
  await gateway("register", second);
  await page.context().clearCookies();
  await signIn(page, second, "/profile");
  await expect(page).toHaveURL("/profile");
  await page.goto(`/invite#${token}`);
  await expect(page.getByRole("alert").filter({ hasText: "not valid" })).toBeVisible();
});
