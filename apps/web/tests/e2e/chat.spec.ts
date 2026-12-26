import { expect, gateway, signIn, test } from "./fixtures";

async function hikers(username: string) {
  const ravi = `${username}-ravi`;
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi]);
  return { ravi, groupId, path: `/groups/${groupId}/chat` };
}

test("members write to each other, and a deleted message disappears for both", async ({ page, username, browser }) => {
  const { ravi, groupId, path } = await hikers(username);
  await signIn(page, username, "/groups");
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("region", { name: "Your groups" }).getByRole("link", { name: "Weekend hikers" }).click();
  await expect(page).toHaveURL(path);
  await expect(page.getByText("No messages yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
  const field = page.getByRole("textbox", { name: "Message Weekend hikers" });
  await field.fill("Who brings");
  await field.press("Shift+Enter");
  await field.pressSequentially("water?");
  await field.press("Enter");
  const mine = page.getByRole("log").getByText("Who brings\nwater?");
  await expect(mine).toBeVisible();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();

  const other = await (await browser.newContext()).newPage();
  await signIn(other, ravi, path);
  await expect(other.getByRole("log").getByText("Asha")).toBeVisible();
  await other.getByRole("textbox", { name: "Message Weekend hikers" }).fill("Me <b>!</b>");
  await other.getByRole("button", { name: "Send" }).click();
  // Without loading the page again, on both sides.
  await expect(page.getByRole("log").getByText("Me <b>!</b>")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Options for your message/ })).toHaveCount(1);
  await page.getByRole("button", { name: "Options for the message: Me" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Copy"]); // Nobody else's can be deleted.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Options for your message: Who brings" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(mine).toHaveCount(0);
  await expect(other.getByText("This message was deleted")).toBeVisible();
  expect((await gateway("chatIn", groupId)).map(({ text }) => text)).toEqual(["", "Me <b>!</b>"]);
  await other.context().close();
});

test("a message that fails stays, and sent again it appears once", async ({ page, username }) => {
  const { groupId, path } = await hikers(username);
  await signIn(page, username, path);
  const field = page.getByRole("textbox", { name: "Message Weekend hikers" });
  await expect(field).toBeEnabled(); // Otherwise the failures below could hit the page itself.
  // The server stored it, but the answer was lost.
  await gateway("failNext", username, "sendChatMessage", { status: 503, reason: "UNAVAILABLE", afterCommit: true });
  // Long enough that no look finds the message before somebody presses "Send again".
  for (let i = 0; i < 4; i += 1) await gateway("failNext", username, "listChatMessages", { status: 503, reason: "UNAVAILABLE" });
  await field.fill("Hello");
  await field.press("Enter");
  await expect(page.getByText(/^Not sent\./)).toBeVisible();
  await page.getByRole("button", { name: "Send again" }).click();
  await expect(page.getByText(/^Not sent\./)).toHaveCount(0);
  await expect(page.getByText("Hello", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Sending…")).toHaveCount(0);
  expect(await gateway("chatIn", groupId)).toHaveLength(1);
});

test("the newest messages stand in view, older ones come while scrolling up", async ({ page, username }) => {
  const { ravi, groupId, path } = await hikers(username);
  for (let n = 1; n <= 70; n += 1) await gateway("sayAs", groupId, ravi, `Message ${n}`);
  await signIn(page, username, path);
  const log = page.getByRole("log");
  await expect(log.getByText("Message 70", { exact: true })).toBeInViewport();
  await expect(log.getByText("Message 20", { exact: true })).toHaveCount(0);
  await log.evaluate((list) => { list.scrollTop = 0; });
  await expect(log.getByText("Message 1", { exact: true })).toBeAttached();
  await expect(log.getByRole("button", { name: "Show older messages" })).toHaveCount(0);
  // What was being read has not moved away.
  await expect(log.getByText("Message 21", { exact: true })).toBeInViewport();
  // Somebody who reads older messages is not moved by a new one.
  await gateway("sayAs", groupId, ravi, "Message 71");
  await expect(log.getByText("Message 71", { exact: true })).toBeAttached();
  await expect(log.getByText("Message 21", { exact: true })).toBeInViewport();
});

test("a search marks the messages, and goes from one to the next", async ({ page, username }) => {
  const { ravi, groupId, path } = await hikers(username);
  for (let n = 1; n <= 40; n += 1) await gateway("sayAs", groupId, ravi, n % 20 === 5 ? `Bring Water ${n}` : `Message ${n}`);
  await signIn(page, username, path);
  const log = page.getByRole("log");
  await page.getByRole("button", { name: "Search the messages" }).click();
  const field = page.getByRole("searchbox", { name: "Search the messages" });
  await expect(field).toBeFocused();
  await field.fill("water");
  await expect(page.getByText("1 of 2")).toBeVisible();
  await expect(log.getByText("Bring Water 25")).toBeInViewport();
  await expect(log.locator("mark")).toHaveText(["Water", "Water"]);
  await field.press("Enter");
  await expect(log.getByText("Bring Water 5", { exact: true })).toBeInViewport();
  await page.getByRole("button", { name: "Go to the newest message" }).click();
  await expect(log.getByText("Message 40", { exact: true })).toBeInViewport();
  await field.press("Escape");
  await expect(log.locator("mark")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Search the messages" })).toBeFocused();
});

test("a group that is too small can be read, and whoever was removed sees nothing more", async ({ page, username }) => {
  const { ravi, groupId, path } = await hikers(username);
  await gateway("sayAs", groupId, ravi, "Hello Asha");
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_RESTRICTED");
  await signIn(page, username, path);
  await expect(page.getByRole("log").getByText("Hello Asha")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByText("Invite people to use everything again.")).toBeVisible();

  await gateway("setGroupStatus", groupId, "GROUP_STATUS_ACTIVE");
  await page.context().clearCookies();
  await signIn(page, ravi, path);
  await expect(page.getByRole("log").getByText("Hello Asha")).toBeVisible();
  await gateway("removeFromGroup", groupId, ravi);
  await expect(page.getByText("Hello Asha")).toHaveCount(0);
});

test("the owner chooses a photo and a banner from the album", async ({ page, username, browser }) => {
  const { ravi, groupId } = await hikers(username);
  const photoId = await gateway("addPhoto", groupId, ravi, "Lake view", 1);
  await signIn(page, username, `/groups/${groupId}/settings`);
  await page.getByRole("button", { name: "Change photo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Use: Lake view" }).click();
  await expect(page.getByText("The group’s photo is changed.")).toBeVisible();
  await expect(page.locator(".oval-group .group-picture")).toBeVisible();
  await page.getByRole("button", { name: "Change banner" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Use: Lake view" }).click();
  await expect(page.getByText("The banner is changed.")).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await signIn(other, ravi, "/groups");
  await expect(other.locator(".group-card .group-picture")).toHaveCount(2);
  // Without the photo, the initials stand there again.
  await gateway("deletePhoto", groupId, photoId);
  await other.goto(`/groups/${groupId}`);
  await expect(other.locator(".oval-group")).toHaveText("WH");
  await expect(other.locator(".group-picture")).toHaveCount(0);
  await other.context().close();
  await page.getByRole("button", { name: "Remove banner" }).click();
  await expect(page.getByRole("button", { name: "Remove banner" })).toHaveCount(0);
});

test("members see who is online", async ({ page, username }) => {
  const { ravi, groupId } = await hikers(username);
  await gateway("seeAs", ravi, 90);
  await signIn(page, username, `/groups/${groupId}`);
  await expect(page.getByRole("listitem").filter({ hasText: "Ravi" }).getByText(/^Last seen/)).toBeVisible();
  await gateway("seeAs", ravi, 0);
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: "Ravi" }).getByText("Online now")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Asha (you)" }).getByText("Online now")).toBeVisible();
});
