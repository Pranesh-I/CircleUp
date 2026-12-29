import type { Page } from "@playwright/test";
import { choose, expect, gateway, hold, signIn, test } from "./fixtures";

/** A group that `username` owns, with one other member. */
async function owned(username: string) {
  const other = `${username}-other`;
  await gateway("register", username, "Asha");
  await gateway("register", other, "Ravi");
  return { other, groupId: await gateway("createGroup", "Weekend hikers", [username, other]) };
}
const members = (page: Page) => page.getByRole("main").getByRole("listitem");

test("invites by email and by phone, and the invited person joins", async ({ page, username, browser }) => {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-guest`, "Meera");
  const groupId = await gateway("createGroup", "Weekend hikers", [username]);
  await signIn(page, username, `/groups/${groupId}/invitations`);
  const address = page.getByLabel("Email address or phone number");

  await address.fill("98765 43210");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(address).toBeFocused();
  await expect(address).toHaveAccessibleDescription(/with its country code/);

  await address.fill("+91 98765 43210");
  await address.press("Enter");
  // Nobody can be reached by CircleUp at a phone number, so the owner gets a link and sends it.
  await expect(page.getByText("The invitation for +919876543210 is ready.")).toBeVisible();
  const href = await page.getByRole("link", { name: "Send with WhatsApp" }).getAttribute("href");
  expect(decodeURIComponent(href!)).toMatch(/^https:\/\/wa\.me\/919876543210\?text=Join Weekend hikers on CircleUp: http:\/\/localhost:3100\/invite#[\w-]+$/);
  await expect(address).toHaveValue("");
  await address.fill(`${username}-guest@example.com`);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(page.getByText(`We are sending an invitation to ${username}-guest@example.com.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Send with WhatsApp" })).toHaveCount(0);
  await expect(members(page)).toHaveCount(2);
  // Sent again, it replaces the first.
  await address.fill(`${username}-guest@example.com`);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(address).toHaveValue("");
  await expect(members(page)).toHaveCount(2);

  const guest = await browser.newPage();
  await signIn(guest, `${username}-guest`, "/groups");
  await guest.getByRole("button", { name: "Join Weekend hikers" }).click();
  await expect(guest).toHaveURL(`/groups/${groupId}`);
  await guest.close();
});

test("explains the limit for invitations and keeps the address", async ({ page, username }) => {
  await gateway("register", username);
  const groupId = await gateway("createGroup", "Weekend hikers", [username]);
  await signIn(page, username, `/groups/${groupId}/invitations`);
  await gateway("failNext", username, "createInvitation", { status: 429, reason: "RESOURCE_EXHAUSTED" });
  await page.getByLabel("Email address or phone number").fill("meera@example.com");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "create an invitation link instead" })).toBeVisible();
  await expect(page.getByLabel("Email address or phone number")).toHaveValue("meera@example.com");
});

test("the owner removes a member, who loses access", async ({ page, username, browser }) => {
  const { other, groupId } = await owned(username);
  const theirs = await browser.newPage();
  await signIn(theirs, other, `/groups/${groupId}`);
  await theirs.getByRole("button", { name: "Options for Asha" }).click();
  await expect(theirs.getByRole("menuitem")).toHaveText(["Report", "Block"]);

  await signIn(page, username, `/groups/${groupId}`);
  await choose(page, "Ravi", "Remove from the group");
  const dialog = page.getByRole("dialog", { name: "Remove Ravi from Weekend hikers?" });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Options for Ravi" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  // A short press only explains what to do.
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(dialog.getByText("Hold it longer")).toBeVisible();
  await hold(dialog.getByRole("button", { name: "Remove" }));
  await expect(page.getByText("Ravi is no longer in this group.")).toBeVisible();
  await expect(members(page)).toHaveCount(1);
  await expect(page.getByText("Too few members")).toBeVisible();

  await theirs.reload();
  await expect(theirs.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await theirs.close();
});

test("removing again after a lost answer succeeds", async ({ page, username }) => {
  const { groupId } = await owned(username);
  await signIn(page, username, `/groups/${groupId}`);
  await gateway("failNext", username, "removeMember", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await choose(page, "Ravi", "Remove from the group");
  await hold(page.getByRole("dialog").getByRole("button", { name: "Remove" }));
  await expect(page.getByRole("alert").filter({ hasText: "took too long" })).toBeVisible();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Remove" }));
  await expect(page.getByText("Ravi is no longer in this group.")).toBeVisible();
});

test("the owner hands the group over and then leaves", async ({ page, username }) => {
  const { groupId } = await owned(username);
  await signIn(page, username, `/groups/${groupId}`);
  await expect(page.getByText("Make another member the owner first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave group" })).toBeHidden();
  await choose(page, "Ravi", "Make owner");
  await page.getByRole("dialog").getByRole("button", { name: "Make owner" }).click();
  await expect(page.getByText("Ravi is now the owner of this group.")).toBeVisible();
  await expect(members(page).filter({ hasText: "Ravi" })).toContainText("Owner");
  await page.getByRole("button", { name: "Options for Ravi" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Report", "Block"]);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Leave group" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Leave" }));
  await expect(page).toHaveURL("/groups");
  await expect(page.getByText("You are not in a group yet")).toBeVisible();
});

test("explains a member who cannot become the owner, and one who has left", async ({ page, username }) => {
  const { other, groupId } = await owned(username);
  await signIn(page, username, `/groups/${groupId}`);
  await gateway("setAccountStatus", other, "ACCOUNT_STATUS_SUSPENDED");
  await choose(page, "Ravi", "Make owner");
  await page.getByRole("dialog").getByRole("button", { name: "Make owner" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose somebody else" })).toBeVisible();
  // From a fresh page, because the refusal itself also reloads the list.
  await page.reload();
  await expect(members(page)).toHaveCount(2);
  await gateway("removeFromGroup", groupId, other);
  await choose(page, "Ravi", "Make owner");
  await page.getByRole("dialog").getByRole("button", { name: "Make owner" }).click();
  // The refusal reloads the list, so the person disappears from it.
  await expect(members(page)).toHaveCount(1);
});

test("a person who is no longer the owner is refused", async ({ page, username, browser }) => {
  const { other, groupId } = await owned(username);
  await signIn(page, username, `/groups/${groupId}`);
  const second = await browser.newPage();
  await signIn(second, username, `/groups/${groupId}`);
  await choose(second, "Ravi", "Make owner");
  await second.getByRole("dialog").getByRole("button", { name: "Make owner" }).click();
  await expect(second.getByText("Ravi is now the owner of this group.")).toBeVisible();
  await second.close();
  await choose(page, "Ravi", "Remove from the group");
  await hold(page.getByRole("dialog").getByRole("button", { name: "Remove" }));
  await expect(page.getByRole("button", { name: "Leave group" })).toBeVisible();
  await page.getByRole("button", { name: "Options for Ravi" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Report", "Block"]);
  await page.keyboard.press("Escape");
  expect(other).toBeTruthy();
});

test("the only member closes the group by leaving", async ({ page, username }) => {
  await gateway("register", username);
  const groupId = await gateway("createGroup", "Weekend hikers", [username]);
  await signIn(page, username, `/groups/${groupId}`);
  await page.getByRole("button", { name: "Leave and close group" }).click();
  await expect(page.getByRole("dialog")).toContainText("cannot be opened again");
  await hold(page.getByRole("dialog").getByRole("button", { name: "Leave and close" }));
  await expect(page).toHaveURL("/groups");
});

test("a suspended group can be left but not managed", async ({ page, username }) => {
  const { other, groupId } = await owned(username);
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_SUSPENDED");
  await signIn(page, username, `/groups/${groupId}`);
  await expect(page.getByText("cannot be handed over in its current state")).toBeVisible();
  await page.getByRole("button", { name: "Options for Ravi" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Report", "Block"]);
  await page.keyboard.press("Escape");
  await page.context().clearCookies();
  await signIn(page, other, `/groups/${groupId}`);
  await page.getByRole("button", { name: "Leave group" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Leave" }));
  await expect(page).toHaveURL("/groups");
});
