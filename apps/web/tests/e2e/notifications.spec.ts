import type { Page } from "@playwright/test";
import { expect, gateway, signIn, test } from "./fixtures";

const choice = (page: Page, name: string) => page.getByRole("switch", { name });

test("one kind is switched off and on again, and the rest stays as it was", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  // Two things that the page does not show.
  await gateway("setPreferences", username, { pushEnabled: true, emailEnabled: true, smsEnabled: false, mutedKinds: ["NOTIFICATION_KIND_EXPENSE_CHANGED"] });
  await signIn(page, username, "/settings");
  await choice(page, "Incoming calls").click();
  await expect(choice(page, "Incoming calls")).not.toBeChecked();
  expect(await gateway("preferencesOf", username)).toEqual({ pushEnabled: true, emailEnabled: true, smsEnabled: false, mutedKinds: ["NOTIFICATION_KIND_EXPENSE_CHANGED", "NOTIFICATION_KIND_INCOMING_CALL"] });

  await page.reload();
  await expect(choice(page, "Incoming calls")).not.toBeChecked();
  await choice(page, "Incoming calls").click();
  await expect(choice(page, "Incoming calls")).toBeChecked();
  expect((await gateway("preferencesOf", username)).mutedKinds).toEqual(["NOTIFICATION_KIND_EXPENSE_CHANGED"]);
});

test("everything is switched off at once, and then no kind can be chosen", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/settings");
  await choice(page, "Notifications on your phones").click();
  await expect(choice(page, "Notifications on your phones")).not.toBeChecked();
  await expect(choice(page, "Reminders before an event")).toBeDisabled();
  expect((await gateway("preferencesOf", username)).pushEnabled).toBe(false);
});

test("names and messages are hidden and shown again", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/settings");
  await expect(choice(page, "Show names and messages")).toBeChecked();
  await choice(page, "Show names and messages").click();
  await expect(choice(page, "Show names and messages")).not.toBeChecked();
  expect((await gateway("preferencesOf", username)).hidePreviews).toBe(true);
  await page.reload();
  await choice(page, "Show names and messages").click();
  await expect(choice(page, "Show names and messages")).toBeChecked();
  expect((await gateway("preferencesOf", username)).hidePreviews).toBe(false);
});

test("a switch goes back when saving failed", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("failNext", username, "updatePreferences", { status: 503, reason: "UNAVAILABLE" });
  await signIn(page, username, "/settings");
  await choice(page, "An event starts").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("temporarily unavailable");
  await expect(choice(page, "An event starts")).toBeChecked();
  await page.route("**/api/v1/me/notification-preferences", (route) => route.abort(), { times: 1 });
  await choice(page, "An event starts").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("could not reach CircleUp");
  await expect(choice(page, "An event starts")).toBeChecked();
});

test("the wallpaper can be chosen when the notifications cannot be loaded", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  for (let i = 0; i < 2; i += 1) await gateway("failNext", username, "getPreferences", { status: 503, reason: "UNAVAILABLE" });
  await signIn(page, username, "/settings");
  await expect(page.getByText("Your notification choices could not be loaded.")).toBeVisible();
  await expect(page.getByRole("radio").first()).toBeEnabled();
});

test("what a phone changed meanwhile is not undone", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/settings");
  await choice(page, "An event starts").click();
  await expect(choice(page, "An event starts")).not.toBeChecked();
  await gateway("setPreferences", username, { pushEnabled: true, emailEnabled: false, smsEnabled: false, mutedKinds: ["NOTIFICATION_KIND_INCOMING_CALL"] });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // Back to this page.
  await expect(choice(page, "Incoming calls")).not.toBeChecked();
  await expect(choice(page, "An event starts")).toBeChecked();
  await choice(page, "Reminders before an event").click();
  await expect(choice(page, "Reminders before an event")).not.toBeChecked();
  expect((await gateway("preferencesOf", username)).mutedKinds).toEqual(["NOTIFICATION_KIND_INCOMING_CALL", "NOTIFICATION_KIND_EVENT_REMINDER"]);
});

test("one group is muted and heard again, and the others stay as they are", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  const noisy = await gateway("createGroup", "College", [username]);
  const family = await gateway("createGroup", "Family", [username]);
  await signIn(page, username, `/groups/${noisy}`);
  await choice(page, "Mute this group").click();
  await expect(choice(page, "Mute this group")).toBeChecked();
  expect((await gateway("preferencesOf", username)).mutedGroupIds).toEqual([noisy]);
  await page.goto(`/groups/${family}`);
  await expect(choice(page, "Mute this group")).not.toBeChecked();

  await page.goto("/settings"); // Another choice does not change it.
  await choice(page, "Payment reminders").click();
  await expect(choice(page, "Payment reminders")).not.toBeChecked();
  expect((await gateway("preferencesOf", username)).mutedGroupIds).toEqual([noisy]);
  await page.goto(`/groups/${noisy}`);
  await choice(page, "Mute this group").click();
  await expect(choice(page, "Mute this group")).not.toBeChecked();
  expect((await gateway("preferencesOf", username)).mutedGroupIds).toEqual([]);
});

test("a group stays audible when muting failed", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  const groupId = await gateway("createGroup", "College", [username]);
  await signIn(page, username, `/groups/${groupId}`);
  await gateway("failNext", username, "setGroupMute", { status: 503, reason: "UNAVAILABLE" });
  await choice(page, "Mute this group").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("temporarily unavailable");
  await expect(choice(page, "Mute this group")).not.toBeChecked();
});
