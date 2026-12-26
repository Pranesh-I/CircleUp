import { expect, gateway, hold, signIn, test } from "./fixtures";

test("creates a group and an invitation link, then withdraws it", async ({ page, username, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await gateway("register", username, "Asha");
  await signIn(page, username, "/groups");
  await expect(page.getByText("You are not in a group yet")).toBeVisible();

  await page.getByRole("link", { name: "Create a group" }).click();
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByLabel("Name")).toBeFocused();
  await expect(page.getByLabel("Name")).toHaveAccessibleDescription(/Enter a name/);
  await page.getByLabel("Name").fill("Weekend hikers");
  await page.getByLabel("Organization").selectOption("Riverside Club");
  await page.getByRole("button", { name: "Create group" }).click();

  await expect(page.getByRole("heading", { name: "Invite people to Weekend hikers" })).toBeVisible();
  await expect(page.getByText("There are no open invitations.")).toBeVisible();
  await page.getByRole("button", { name: "Create invitation link" }).click();
  const link = page.getByLabel("Send this link");
  await expect(link).toHaveValue(/^http:\/\/localhost:3100\/invite#[\w-]+$/);
  await expect(page.getByRole("button", { name: "Withdraw: Invitation link" })).toBeVisible();
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await link.inputValue());

  await page.reload();
  await expect(link).toBeHidden(); // The API returns the token once.
  await page.getByRole("button", { name: "Withdraw: Invitation link" }).click();
  await expect(page.getByText("There are no open invitations.")).toBeVisible();

  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("link", { name: "See all groups" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Weekend hikers" })).toContainText("Waiting for members");
});

test("a retry after a lost answer creates only one group", async ({ page, username }) => {
  await gateway("register", username);
  await signIn(page, username, "/groups/new");
  await gateway("failNext", username, "createGroup", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByLabel("Name").fill("Only once");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "took too long" })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Only once");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { name: "Invite people to Only once" })).toBeVisible();
  await page.goto("/groups");
  await expect(page.getByRole("listitem").filter({ hasText: "Only once" })).toHaveCount(1);
});

test("shows the API's refusal in the form", async ({ page, username }) => {
  await gateway("register", username);
  await signIn(page, username, "/groups/new");
  await gateway("failNext", username, "createGroup", { status: 400, reason: "INVALID_ARGUMENT", message: "Name contains a forbidden word" });
  await page.getByLabel("Name").fill("Forbidden");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Name contains a forbidden word" })).toBeVisible();
});

test("keeps the form when the session ends, and leads back to it", async ({ page, username, context }) => {
  await gateway("register", username);
  await signIn(page, username, "/groups/new");
  await page.getByLabel("Name").fill("Weekend hikers");
  await context.clearCookies();
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Your session ended" })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Weekend hikers");
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth/login?returnTo=%2Fgroups%2Fnew");
});

test("pages through many groups", async ({ page, username }) => {
  await gateway("register", username);
  for (let i = 1; i <= 21; i += 1) await gateway("createGroup", `Group ${i}`, [username]);
  await signIn(page, username, "/groups");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(20);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.getByRole("link", { name: "Group 21" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next page" })).toBeHidden();
  await page.getByRole("link", { name: "First page" }).click();
  await expect(page.getByRole("link", { name: "Group 1", exact: true })).toBeVisible();
});

test("only the owner can invite", async ({ page, username }) => {
  const owner = `${username}-owner`;
  await gateway("register", owner);
  await gateway("register", username);
  const groupId = await gateway("createGroup", "Weekend hikers", [owner, username]);
  await signIn(page, username, `/groups/${groupId}/invitations`);
  await expect(page.getByText("Only the owner of the group can invite people.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create invitation link" })).toBeHidden();
});

test("the owner can create a link while the API cannot list invitations", async ({ page, username }) => {
  await gateway("register", username);
  await gateway("notBuilt", username, "listGroupInvitations");
  const groupId = await gateway("createGroup", "Weekend hikers", [username]);
  await signIn(page, username, `/groups/${groupId}/invitations`);
  await expect(page.getByText("Open invitations cannot be shown or withdrawn yet.")).toBeVisible();
  await page.getByRole("button", { name: "Create invitation link" }).click();
  await expect(page.getByLabel("Send this link")).toHaveValue(/\/invite#[\w-]+$/);
  await expect(page.getByText("It admits one person")).toBeVisible();
});

test("says that the next page is loading", async ({ page, username }) => {
  await gateway("register", username);
  await signIn(page, username, "/groups");
  let answer!: () => void;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("**/profile?_rsc=*", async (route) => { await held; await route.continue(); });
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Loading…" })).toBeVisible();
  answer();
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  await expect(page.getByText("Loading…")).toBeHidden();
});

test("a group leads to its pages, and Home to the other groups", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  const other = await gateway("createGroup", "Book circle", [username]);
  await signIn(page, username, "/groups/new");
  await page.getByLabel("Name", { exact: true }).fill("Weekend hikers");
  await page.getByRole("button", { name: "Create group" }).click();
  const here = page.getByRole("navigation", { name: "This group", exact: true });
  await expect(here.getByRole("link", { name: "Members" })).toBeVisible();
  await here.getByRole("link", { name: "Expenses" }).click();
  await expect(here.getByRole("link", { name: "Expenses" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("region", { name: "Your groups" }).getByRole("link", { name: "Book circle" }).click();
  await expect(page).toHaveURL(new RegExp(`/groups/${other}/chat$`));
  await here.getByRole("link", { name: "Members" }).click();
  await page.getByRole("button", { name: "Leave and close group" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Leave and close" }));
  await expect(page).toHaveURL(/\/groups$/);
  await page.getByRole("link", { name: "Weekend hikers" }).click();
  await expect(here).toBeVisible();

  // On a phone, the tabs are at the bottom.
  await page.setViewportSize({ width: 360, height: 740 });
  await here.getByRole("link", { name: "Map" }).click();
  await expect(page.getByRole("heading", { name: "Map" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Profile" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Home shows six groups at a time, in the wallpaper and the menu that were chosen", async ({ page, username }) => {
  await gateway("register", username);
  for (let i = 1; i <= 8; i += 1) await gateway("createGroup", `Circle ${i}`, [username]);
  await signIn(page, username);
  await page.goto("/");
  const groups = page.getByRole("region", { name: "Your groups" });
  await expect(groups.getByRole("listitem")).toHaveCount(6);
  await expect(groups.getByRole("button", { name: "Previous group" })).toBeDisabled();
  await groups.getByRole("button", { name: "Next group" }).click();
  await groups.getByRole("button", { name: "Next group" }).click();
  await expect(groups.getByRole("button", { name: "Next group" })).toBeDisabled();
  await expect(groups.getByRole("link", { name: "Circle 8" })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "City night" }).check();
  await page.getByRole("button", { name: "Narrow menu" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: "City night, in use" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Narrow menu", pressed: true })).toBeVisible();
  expect((await page.locator("header").boundingBox())?.width).toBe(72);
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.locator(".wallpaper-city")).toBeVisible();
});

test("finds a group by its name", async ({ page, username }) => {
  await gateway("register", username);
  for (const name of ["Weekend hikers", "Book circle"]) await gateway("createGroup", name, [username]);
  await signIn(page, username, "/groups");
  await page.getByLabel("Search your groups").fill("BOOK");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("link", { name: "Book circle" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Weekend hikers" })).toBeHidden();
  await page.getByRole("link", { name: "Show all" }).click();
  await expect(page.getByRole("link", { name: "Weekend hikers" })).toBeVisible();
});

test("the groups can be put in another order, with the mouse and with the keyboard", async ({ page, username }) => {
  await gateway("register", username);
  for (const name of ["Cooks", "Runners", "Singers"]) await gateway("createGroup", name, [username]);
  await signIn(page, username, "/groups");
  const names = page.getByRole("main").getByRole("heading", { level: 2 });
  const before = await names.allTextContents();
  const handle = page.getByRole("button", { name: `Move ${before[0]}` });
  await handle.press("ArrowDown");
  await expect(names).toHaveText([before[1]!, before[0]!, before[2]!]);
  await expect(handle).toBeFocused();

  // The cards still glide to their places.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((one) => one.finished)));
  await handle.hover();
  await page.mouse.down();
  const last = (await page.getByRole("button", { name: `Move ${before[2]}` }).boundingBox())!;
  await page.mouse.move(last.x + 20, last.y + 60, { steps: 8 });
  await page.mouse.up();
  const after = [before[1]!, before[2]!, before[0]!];
  await expect(names).toHaveText(after);
  await page.reload();
  await expect(names).toHaveText(after);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Your groups" }).getByRole("listitem")).toContainText(after);
});

test("dark mode counts at once and on the next page", async ({ page, username }) => {
  await gateway("register", username);
  await signIn(page, username, "/groups");
  const button = page.getByRole("switch", { name: "Dark mode" });
  await button.click();
  await expect(button).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(17, 16, 23)");
  await button.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
