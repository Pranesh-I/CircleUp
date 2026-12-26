import { expect, gateway, signIn, test } from "./fixtures";

test.use({ timezoneId: "Asia/Kolkata" });
const clock = (time: number | string) => new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(time));

test("shows every time on the viewer's own clock", async ({ page, username }) => {
  const ravi = `${username}-r`;
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi]);
  const group = `/groups/${groupId}`;
  // One evening in UTC. In India midnight lies between them.
  await gateway("addPhoto", groupId, ravi, "Before midnight", 0, "2026-12-20T18:20:00Z");
  await gateway("addPhoto", groupId, ravi, "After midnight", 1, "2026-12-20T18:40:00Z");
  const expenseId = await gateway("addExpense", groupId, ravi, "Tent", "10000", [username, ravi]);
  const pinId = await gateway("pinAs", groupId, ravi, "Meeting point", 12.9, 77.6);
  expect(pinId).toBeTruthy();
  const callId = await gateway("callAs", groupId, ravi);
  await gateway("endCallAs", groupId, callId, ravi);

  await signIn(page, username, `${group}/photos`);
  await expect(page.getByText("21 Dec 2026", { exact: true })).toBeVisible();
  await expect(page.getByText("20 Dec 2026", { exact: true })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "After midnight" })).toContainText("00:10");
  await page.getByRole("button", { name: "Open: Before midnight" }).click();
  await expect(page.getByRole("dialog")).toContainText("Ravi, 20 Dec 2026, 23:50.");
  await page.keyboard.press("Escape");

  await page.goto(`${group}/calls`);
  const { startTime } = await gateway("callAsStored", groupId, callId);
  await expect(page.getByRole("listitem").filter({ hasText: "Audio call" })).toContainText(`${clock(startTime!)}, less than a minute`);
  for (const path of [group, `${group}/invitations`, `${group}/expenses/${expenseId}`, `${group}/location`, `${group}/calls/${callId}`]) {
    await page.goto(path);
    const times = page.locator("main time");
    if (path !== `${group}/invitations`) await expect(times.first(), path).toHaveText(/\d\d:\d\d$/);
    await expect(page.getByRole("main"), path).not.toContainText(/\d\d:\d\d UTC/);
  }
});
