import type { Page } from "@playwright/test";
import { toWallTime } from "../../src/lib/event-time.ts";
import { APP_WITHOUT_CALLS, expect, gateway, gatewayWithoutCalls, hold, signIn, test } from "./fixtures";

test.use({ timezoneId: "Asia/Kolkata" });

const HOUR = 60;
const DAY = 24 * HOUR;
/** What a clock in India shows in this many minutes. */
const wall = (minutes: number) => toWallTime(Date.now() + minutes * 60_000, "Asia/Kolkata");

/** Asha (`username`) owns the group. Ravi and Meera are members. */
async function trio(username: string, control = gateway) {
  const [ravi, meera] = [`${username}-r`, `${username}-m`];
  await control("register", username, "Asha");
  await control("register", ravi, "Ravi");
  await control("register", meera, "Meera");
  const groupId = await control("createGroup", "Weekend hikers", [username, ravi, meera]);
  return { ravi, meera, groupId, path: `/groups/${groupId}/events` };
}
const plan = (page: Page) => page.getByRole("button", { name: "Plan event" });
const answer = (page: Page, name: string) => page.getByRole("group", { name: "Your answer" }).getByRole("button", { name, exact: true });
const stored = async (groupId: string, eventId: string, control = gateway) => (await control("eventAsStored", groupId, eventId)) as Record<string, unknown>;

test("plans an event in the device's time zone", async ({ page, username }) => {
  const { groupId } = await trio(username);
  await signIn(page, username, `/groups/${groupId}`);
  await page.getByRole("link", { name: "Events" }).click();
  await expect(page.getByText("Nothing is planned yet.")).toBeVisible();
  await page.getByRole("link", { name: "Plan an event" }).click();
  await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Kolkata");
  await plan(page).click();
  await expect(page.getByLabel("Title")).toBeFocused();
  await page.getByLabel("Title").fill("Sunrise walk");
  await page.getByLabel("Start", { exact: true }).fill(wall(-HOUR));
  await plan(page).click();
  await expect(page.getByLabel("Start", { exact: true })).toHaveAccessibleDescription("Choose a time in the future.");
  const [start, end] = [wall(2 * DAY), wall(2 * DAY + HOUR)];
  await page.getByLabel("Start", { exact: true }).fill(start);
  await page.getByLabel("End (optional)").fill(wall(DAY));
  await plan(page).click();
  await expect(page.getByLabel("End (optional)")).toHaveAccessibleDescription(/The end must be after the start\.$/);
  await page.getByLabel("End (optional)").fill(end);
  await page.getByLabel("Place (optional)").fill("Old bridge");
  await page.getByLabel("Description (optional)").fill("Bring water.\nAnd a torch.");
  await page.getByRole("checkbox", { name: "1 day before" }).check();
  await plan(page).dblclick();

  await expect(page.getByRole("heading", { name: "Sunrise walk" })).toBeVisible();
  await expect(page.getByText("Bring water.\nAnd a torch.")).toBeVisible();
  await expect(page.getByText("1 day before, 1 hour before")).toBeVisible();
  await expect(page.getByText("Everybody is notified")).toBeVisible();
  await expect(page.getByText(/Your time/)).toHaveCount(0); // The same as the event's.
  const event = await stored(groupId, page.url().split("/").pop()!);
  expect(toWallTime(event.startTime as string, "Asia/Kolkata")).toBe(start);
  expect(toWallTime(event.endTime as string, "Asia/Kolkata")).toBe(end);
  await page.getByRole("link", { name: "Back to events" }).click();
  await expect(page.getByRole("link", { name: "Sunrise walk" })).toHaveCount(1);
});

test("a retry after a lost answer plans only one event", async ({ page, username }) => {
  const { path } = await trio(username);
  await signIn(page, username, `${path}/new`);
  await gateway("failNext", username, "createEvent", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByLabel("Title").fill("Sunrise walk");
  await page.getByLabel("Start", { exact: true }).fill(wall(DAY));
  await plan(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "took too long" })).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Sunrise walk");
  await plan(page).click();
  await expect(page.getByRole("heading", { name: "Sunrise walk" })).toBeVisible();
  await page.goto(path);
  await expect(page.getByRole("link", { name: "Sunrise walk" })).toHaveCount(1);
});

test("shows an event elsewhere in both time zones", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const id = await gateway("addEvent", groupId, ravi, "Video evening", 0, { startTime: "2028-07-01T18:00:00Z", timeZone: "Europe/Berlin", startAction: "START_ACTION_CALL", callKind: "CALL_KIND_VIDEO" });
  await signIn(page, username, `${path}/${id}`);
  await expect(page.getByText(/1 Jul 2028.*20:00 \(Europe\/Berlin\)/)).toBeVisible();
  await expect(page.getByText(/Your time: .*1 Jul 2028.*23:30/)).toBeVisible();
  await expect(page.getByText("A video call starts")).toBeVisible();
});

test("members answer, and change their answer", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  const id = await gateway("addEvent", groupId, username, "Sunrise walk", DAY);
  await signIn(page, ravi, `${path}/${id}`);
  await expect(page.getByText("No answer yet (3)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel event" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Change event" })).toHaveCount(0);
  await answer(page, "Yes").dblclick();
  await expect(answer(page, "Yes")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Yes (1)")).toBeVisible();
  await gateway("failNext", ravi, "setRsvp", { status: 503, reason: "UNAVAILABLE" });
  await answer(page, "Maybe").click();
  await expect(page.getByRole("alert").filter({ hasText: "temporarily unavailable" })).toBeVisible();
  await expect(answer(page, "Yes")).toHaveAttribute("aria-pressed", "true");
  await answer(page, "Maybe").click();
  await expect(page.getByText("Maybe (1)")).toBeVisible();
  await expect(page.getByText("No answer yet (2)")).toBeVisible();
  await page.goto(path);
  await expect(page.getByText("Your answer: Maybe")).toBeVisible();

  // Somebody without the right who opens the form's address is led back.
  await page.goto(`${path}/${id}/edit`);
  await expect(page).toHaveURL(`${path}/${id}`);
  await gateway("removeFromGroup", groupId, meera);
  await page.reload();
  await expect(page.getByText("No answer yet (1)")).toBeVisible();
});

test("an answer to an event that was just cancelled is explained", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const id = await gateway("addEvent", groupId, username, "Sunrise walk", DAY);
  await signIn(page, ravi, `${path}/${id}`);
  await gateway("failNext", ravi, "setRsvp", { status: 422, reason: "EVENT_NOT_OPEN" });
  await answer(page, "Yes").click();
  await expect(page.getByRole("alert").filter({ hasText: "was cancelled, has started or is over" })).toBeVisible();
});

test("changes only what is different, and never removes the end", async ({ page, username }) => {
  const { groupId, path } = await trio(username);
  const [startTime, endTime] = [DAY, DAY + HOUR].map((m) => new Date(Date.now() + m * 60_000).toISOString()) as [string, string]; // With seconds.
  const id = await gateway("addEvent", groupId, username, "Sunrise walk", DAY, {
    startTime, endTime, reminderMinutesBefore: [45], place: { name: "Old bridge", latitude: 12.5, longitude: 77.25 },
  });
  await signIn(page, username, `${path}/${id}`);
  await expect(page.getByText("Position: 12.50000, 77.25000")).toBeVisible();
  await page.getByRole("link", { name: "Change event" }).click();
  await expect(page.getByRole("checkbox", { name: "45 minutes before" })).toBeChecked();
  await page.getByLabel("End (optional)").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("End (optional)")).toHaveAccessibleDescription(/but not removed\.$/);
  await expect(page.getByLabel("End (optional)")).toBeFocused();
  await page.reload();
  await page.getByLabel("Title").fill("Sunset walk");
  await page.getByRole("checkbox", { name: "45 minutes before" }).uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Sunset walk" })).toBeVisible();
  expect(await stored(groupId, id)).toMatchObject({ startTime, endTime, reminderMinutesBefore: [], version: "2", place: { name: "Old bridge", latitude: 12.5, longitude: 77.25 } });

  // Another tab was faster.
  await page.getByRole("link", { name: "Change event" }).click();
  await page.getByLabel("Title").fill("Evening walk");
  const second = await page.context().newPage();
  await second.goto(`${path}/${id}/edit`);
  await second.getByLabel("Place (optional)").fill("Lake");
  await second.getByRole("button", { name: "Save changes" }).click();
  await expect(second.getByRole("definition").filter({ hasText: "Lake" })).toBeVisible();
  await second.close();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "changed in the meantime" })).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Evening walk");
  expect(await stored(groupId, id)).toMatchObject({ title: "Sunset walk", place: { name: "Lake" } });
});

test("after the start, the start is fixed, and the title, place and description can change", async ({ page, username }) => {
  const { groupId, path } = await trio(username);
  const id = await gateway("addEvent", groupId, username, "Sunrise walk", 5);
  await gateway("shiftEvent", groupId, id, 10);
  await signIn(page, username, path);
  await expect(page.getByRole("listitem").filter({ hasText: "Sunrise walk" })).toContainText("Started");
  await page.goto(`${path}/${id}/edit`);
  await expect(page.getByText("can no longer be changed")).toBeVisible();
  await expect(page.getByLabel("Start", { exact: true })).toHaveCount(0);
  await page.getByLabel("Place (optional)").fill("Lake");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Sunrise walk" })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "Lake" })).toBeVisible();
});

test("after the start, the end and the time zone can still change", async ({ page, username }) => {
  const { groupId, path } = await trio(username);
  const startTime = new Date(Date.now() + 5 * 60_000).toISOString();
  const id = await gateway("addEvent", groupId, username, "Sunrise walk", 5, { startTime, timeZone: "Asia/Kolkata", reminderMinutesBefore: [60] });
  await gateway("shiftEvent", groupId, id, 10);
  const before = await stored(groupId, id);
  await signIn(page, username, `${path}/${id}`);
  await page.getByRole("link", { name: "Change event" }).click();
  await expect(page.getByText(/^Started: /)).toBeVisible();
  const end = page.getByLabel("End (optional)");
  await end.fill(wall(-HOUR));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(end).toHaveAccessibleDescription(/The end must be after the start\.$/);
  await expect(end).toBeFocused();
  const later = wall(2 * HOUR); // Once: the minute can change while the page saves.
  await end.fill(later);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Sunrise walk" })).toBeVisible();
  const ended = await stored(groupId, id);
  expect(toWallTime(ended.endTime as string, "Asia/Kolkata")).toBe(later);
  expect(ended).toMatchObject({ startTime: before.startTime, status: "EVENT_STATUS_STARTED", reminderMinutesBefore: [60], timeZone: "Asia/Kolkata" });

  // Another zone: the end keeps what the clock shows, the start keeps its moment.
  await page.goto(`${path}/${id}/edit`);
  await page.getByLabel("Time zone").selectOption("Asia/Dubai");
  const shown = await end.inputValue();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/\(Asia\/Dubai\)/)).toBeVisible();
  const moved = await stored(groupId, id);
  expect(toWallTime(moved.endTime as string, "Asia/Dubai")).toBe(shown);
  expect(moved).toMatchObject({ startTime: before.startTime, timeZone: "Asia/Dubai" });

  await page.goto(`${path}/${id}/edit`);
  await end.fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(end).toHaveAccessibleDescription(/but not removed\.$/);
});

test("the owner starts, and cancels, somebody else's event", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const id = await gateway("addEvent", groupId, ravi, "Sunrise walk", DAY, { reminderMinutesBefore: [60] });
  await signIn(page, username, `${path}/${id}`);
  await page.getByRole("button", { name: "Notify everybody now" }).click();
  await expect(page.getByRole("dialog")).toContainText("no more reminders are sent");
  await gateway("failNext", username, "callOrNotify", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByRole("dialog").getByRole("button", { name: "Notify" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("took too long");
  await page.getByRole("dialog").getByRole("button", { name: "Notify" }).dblclick();
  await expect(page.getByText("Everybody in the group is being notified.")).toBeVisible();
  await expect(page.getByText("Started", { exact: true })).toBeVisible();
  expect(await gateway("triggeredIn", groupId)).toEqual(["NOTIFY"]); // Once, despite the repeats.

  await gateway("failNext", username, "callOrNotify", { status: 422, reason: "FEATURE_DISABLED" });
  await page.getByRole("button", { name: "Start a call now" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start call" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Calls are switched off");
  await page.getByRole("dialog").getByRole("button", { name: "Start call" }).click();
  await expect(page.getByText("The call was requested.")).toBeVisible();
  expect(await gateway("triggeredIn", groupId)).toEqual(["NOTIFY", "AUDIO"]);
  // It rings for everybody, also for who started it, and lies above the page until there is an answer.
  await page.getByRole("alertdialog", { name: "A call has started" }).getByRole("button", { name: "Decline" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();

  await page.getByRole("button", { name: "Cancel event" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Keep event" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Cancel event" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Cancel event" }));
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Your answer" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel event" })).toHaveCount(0);
});

test("plans an event that starts a call, and changes the kind", async ({ page, username }) => {
  const { groupId, path } = await trio(username);
  await signIn(page, username, `${path}/new`);
  await expect(page.getByRole("radio", { name: "Notify everybody" })).toBeChecked();
  await page.getByLabel("Title").fill("Video evening");
  await page.getByLabel("Start", { exact: true }).fill(wall(DAY));
  await page.getByRole("radio", { name: "Start a video call" }).check();
  await plan(page).click();
  await expect(page.getByText("A video call starts")).toBeVisible();
  const id = page.url().split("/").pop()!;
  expect(await stored(groupId, id)).toMatchObject({ startAction: "START_ACTION_CALL", callKind: "CALL_KIND_VIDEO" });
  await page.goto(`${path}/${id}/edit`);
  await page.getByRole("radio", { name: "Start an audio call" }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("An audio call starts")).toBeVisible();
  expect(await stored(groupId, id)).toMatchObject({ startAction: "START_ACTION_CALL", callKind: "CALL_KIND_AUDIO" });
});

test.describe("without LiveKit", () => {
test.use({ baseURL: APP_WITHOUT_CALLS });
test("offers no calls, but keeps one that another app has planned", async ({ page, username }) => {
  const { groupId, path } = await trio(username, gatewayWithoutCalls);
  const id = await gatewayWithoutCalls("addEvent", groupId, username, "Video evening", DAY, { startAction: "START_ACTION_CALL", callKind: "CALL_KIND_VIDEO" });
  await signIn(page, username, `${path}/new`);
  await expect(page.getByText("Everybody in the group is notified at the start.")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.goto(`${path}/${id}`);
  await expect(page.getByRole("button", { name: "Notify everybody now" })).toBeVisible();
  await expect(page.getByRole("button", { name: /call/i })).toHaveCount(0);
  await page.goto(`${path}/${id}/edit`);
  await expect(page.getByRole("radio", { name: "Start a video call" })).toBeChecked();
  await expect(page.getByRole("radio")).toHaveCount(2);
  await page.getByLabel("Title").fill("Film evening");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Film evening" })).toBeVisible();
  expect(await stored(groupId, id, gatewayWithoutCalls)).toMatchObject({ startAction: "START_ACTION_CALL", callKind: "CALL_KIND_VIDEO" });
  await page.goto(`${path}/${id}/edit`);
  await page.getByRole("radio", { name: "Notify everybody" }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Everybody is notified")).toBeVisible();
});
});

test("in a group with too few members an event can only be cancelled", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  await gateway("addEvent", groupId, username, "Sunrise walk", DAY);
  await gateway("removeFromGroup", groupId, ravi);
  await gateway("removeFromGroup", groupId, meera);
  await signIn(page, username, path);
  await expect(page.getByRole("link", { name: "Plan an event" })).toHaveCount(0);
  await page.getByRole("link", { name: "Sunrise walk" }).click();
  await expect(page.getByText("while the group is active")).toBeVisible();
  await expect(page.getByRole("link", { name: "Change event" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Notify everybody now" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel event" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Cancel event" }));
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
});

test("explains a suspended group, a feature that is off, and hides events from strangers", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const id = await gateway("addEvent", groupId, username, "Sunrise walk", DAY);
  await gateway("forgetEventCreator", groupId, id);
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_SUSPENDED");
  await signIn(page, ravi, `${path}/${id}`); // The list explains it.
  await expect(page).toHaveURL(path);
  await expect(page.getByText("cannot be opened in its current state")).toBeVisible();
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_ACTIVE");
  await gateway("failNext", ravi, "listEvents", { status: 422, reason: "FEATURE_DISABLED" });
  await page.reload();
  await expect(page.getByText("Events are switched off for this group.")).toBeVisible();
  await page.goto(`${path}/${id}`);
  await expect(page.getByText("Somebody who has deleted their account")).toBeVisible();
  await gateway("removeFromGroup", groupId, ravi);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("lists what is coming up in pages, and older events by month", async ({ page, username }) => {
  const { groupId, path } = await trio(username);
  for (let i = 1; i <= 21; i += 1) await gateway("addEvent", groupId, username, `Walk ${i}`, i * DAY);
  const old = await gateway("addEvent", groupId, username, "Old walk", HOUR, { endTime: new Date(Date.now() + 2 * HOUR * 60_000).toISOString() });
  await gateway("shiftEvent", groupId, old, 40 * DAY);
  const { startTime } = await stored(groupId, old);
  await signIn(page, username, path);
  await expect(page.getByRole("listitem")).toHaveCount(20);
  await expect(page.getByRole("link", { name: "Old walk" })).toHaveCount(0);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.getByRole("link", { name: "Walk 21" })).toBeVisible();
  await page.getByRole("link", { name: "Browse by month" }).click();
  await expect(page.getByRole("link", { name: "Month before" })).toBeVisible();
  await page.goto(`${path}?month=${(startTime as string).slice(0, 7)}`);
  await expect(page.getByRole("listitem").filter({ hasText: "Old walk" })).toContainText("Over");
  await page.getByRole("link", { name: "Month before" }).click();
  await expect(page.getByText("There were no events in this month.")).toBeVisible();
});

test("fits a phone", async ({ page, username }) => {
  const { groupId, path } = await trio(username);
  const id = await gateway("addEvent", groupId, username, "W".repeat(200), DAY, { place: { name: "P".repeat(200), address: "A".repeat(500) }, description: "D".repeat(300) });
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, username, path);
  for (const target of [path, `${path}/new`, `${path}/${id}`, `${path}/${id}/edit`]) {
    await page.goto(target);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), target).toBeLessThanOrEqual(360);
  }
});
