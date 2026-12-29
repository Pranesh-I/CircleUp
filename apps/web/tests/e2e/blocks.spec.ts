import { choose, expect, gateway, signIn, test } from "./fixtures";

async function hikers(username: string) {
  const ravi = `${username}-ravi`;
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  return { ravi, groupId: await gateway("createGroup", "Weekend hikers", [username, ravi]) };
}

test("somebody blocked in the chat disappears from it, and comes back when unblocked", async ({ page, username }) => {
  const { ravi, groupId } = await hikers(username);
  await gateway("sayAs", groupId, ravi, "Hello Asha");
  await signIn(page, username, `/groups/${groupId}/chat`);
  const log = page.getByRole("log");
  await page.getByRole("button", { name: "Options for the message: Hello Asha" }).click();
  await page.getByRole("menuitem", { name: "Block this person" }).click();
  await page.getByRole("dialog", { name: "Block Ravi?" }).getByRole("button", { name: "Block" }).click();
  await expect(log.getByText("Hello Asha")).toHaveCount(0);
  await gateway("sayAs", groupId, ravi, "Are you there?");
  await gateway("sayAs", groupId, username, "From my phone");
  await expect(log.getByText("From my phone")).toBeVisible();
  await expect(log.getByText(/there|deleted/)).toHaveCount(0);
  expect(await gateway("unreadBy", groupId, username)).toBe(0);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Unblock Ravi" }).click();
  await expect(page.getByText("You have not blocked anybody.")).toBeVisible();
  await page.goto(`/groups/${groupId}/chat`);
  await expect(log.getByText("Are you there?")).toBeVisible();
});

test("a member can be blocked in the list, which then says so", async ({ page, username }) => {
  const { groupId } = await hikers(username);
  await signIn(page, username, `/groups/${groupId}`);
  await choose(page, "Ravi", "Block");
  await page.getByRole("dialog", { name: "Block Ravi?" }).getByRole("button", { name: "Block" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Ravi" }).getByText("Blocked")).toBeVisible();
  await choose(page, "Ravi", "Unblock in Settings");
  await expect(page.getByRole("button", { name: "Unblock Ravi" })).toBeVisible();
});

test("whoever sent an unwanted invitation can be blocked, and all of theirs go", async ({ page, username }) => {
  const guest = `${username}-guest`;
  await hikers(username);
  await gateway("register", guest, "Meera");
  for (const name of ["Night club", "Day club"]) await gateway("inviteToGroup", await gateway("createGroup", name, [username]), { address: `${guest}@example.com` });
  await signIn(page, guest, "/groups");
  await expect(page.getByRole("button", { name: "Block Asha" })).toHaveCount(2);
  await page.getByRole("button", { name: "Block Asha" }).first().click();
  await page.getByRole("dialog", { name: "Block Asha?" }).getByRole("button", { name: "Block" }).click();
  await expect(page.getByText("Night club")).toHaveCount(0);
  await expect(page.getByText("Day club")).toHaveCount(0);
});
