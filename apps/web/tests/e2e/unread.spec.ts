import { expect, gateway, signIn, test } from "./fixtures";

test("new messages are counted on Home, in the list and at the group, until somebody opens the chat", async ({ page, username }) => {
  const ravi = `${username}-ravi`;
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi]);
  for (const text of ["Hello", "Who brings water?"]) await gateway("sayAs", groupId, ravi, text);
  await signIn(page, username, "/groups");
  await expect(page.getByRole("link", { name: "Weekend hikers, 2 new messages" })).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  const group = page.getByRole("region", { name: "Your groups" }).getByRole("link", { name: /^Weekend hikers/ });
  await expect(group).toHaveAccessibleName("Weekend hikers, 2 new messages");

  await page.goto(`/groups/${groupId}/photos`);
  const chat = page.getByRole("navigation", { name: "This group" }).getByRole("link", { name: /^Chat/ });
  await expect(chat).toHaveAccessibleName("Chat, 2 new messages");
  await chat.click();
  await expect(page.getByRole("log").getByText("Who brings water?")).toBeVisible();
  await expect.poll(() => gateway("unreadBy", groupId, username)).toBe(0);
  // What arrives while the chat is open is seen too.
  await gateway("sayAs", groupId, ravi, "Me!");
  await expect(page.getByRole("log").getByText("Me!")).toBeVisible();
  await expect.poll(() => gateway("unreadBy", groupId, username)).toBe(0);
  await page.getByRole("link", { name: "Events" }).click();
  await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
  await expect(chat).toHaveAccessibleName("Chat");
  await page.getByRole("link", { name: "Home" }).click();
  await expect(group).toHaveAccessibleName("Weekend hikers");
});

test("whoever reads older messages has not seen the new ones", async ({ page, username }) => {
  const ravi = `${username}-ravi`;
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi]);
  for (let n = 1; n <= 40; n += 1) await gateway("sayAs", groupId, ravi, `Message ${n}`);
  await signIn(page, username, `/groups/${groupId}/chat`);
  await expect.poll(() => gateway("unreadBy", groupId, username)).toBe(0);
  const log = page.getByRole("log");
  await log.evaluate((list) => { list.scrollTop = 0; });
  await expect(page.getByRole("button", { name: "Go to the newest message" })).toBeVisible();
  await gateway("sayAs", groupId, ravi, "Message 41");
  await page.getByRole("button", { name: "Go to the newest message, 1 new" }).click({ trial: true });
  expect(await gateway("unreadBy", groupId, username)).toBe(1);
  await page.getByRole("button", { name: "Go to the newest message, 1 new" }).click();
  await expect.poll(() => gateway("unreadBy", groupId, username)).toBe(0);
});
