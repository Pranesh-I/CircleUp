import type { Page } from "@playwright/test";
import { expect, gateway, signIn, test } from "./fixtures";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }, permissions: ["microphone", "camera"] });

/** Asha (`username`) is called. Ravi and Meera are in the same group. */
async function trio(username: string, name = "Weekend hikers") {
  const [ravi, meera] = [`${username}-r`, `${username}-m`];
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  await gateway("register", meera, "Meera");
  return { ravi, meera, groupId: await gateway("createGroup", name, [ravi, username, meera]) };
}
const ringing = (page: Page) => page.getByRole("alertdialog");
const inside = (page: Page) => page.getByRole("heading", { name: "You are in the call" });

test("rings on every page, and Accept leads straight into the call", async ({ page, username }) => {
  const { ravi, groupId } = await trio(username);
  const eventId = await gateway("addEvent", groupId, ravi, "Night walk", 600);
  await signIn(page, username, "/profile");
  await expect(ringing(page)).toHaveCount(0);
  const callId = await gateway("callAs", groupId, ravi, "VIDEO");
  await expect(ringing(page)).toHaveAccessibleName("Ravi is calling");
  await expect(ringing(page)).toContainText("Video call, Weekend hikers");
  await expect(page).toHaveTitle("Ravi is calling");
  for (const path of ["/", "/settings", "/groups", "/debts", ...["", "/photos", "/expenses", "/events", `/events/${eventId}`, "/location", "/calls"].map((one) => `/groups/${groupId}${one}`)]) {
    await page.goto(path);
    await expect(ringing(page), path).toBeVisible();
  }
  await ringing(page).getByRole("button", { name: "Accept" }).click();
  await expect(inside(page)).toBeVisible();
  await expect(page.getByRole("switch", { name: "Microphone" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Camera" })).not.toBeChecked();
  await expect(ringing(page)).toHaveCount(0);
  expect((await gateway("inCall", groupId, callId, username))?.status).toBe("PARTICIPANT_STATUS_JOINED");
});

test("only Accept joins by itself: a link to the call never does", async ({ page, username }) => {
  const { ravi, groupId } = await trio(username);
  const callId = await gateway("callAs", groupId, ravi);
  await signIn(page, username, `/groups/${groupId}/calls/${callId}`);
  await expect(page.getByRole("button", { name: "Join call" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Decline" })).toHaveCount(1); // The page itself has the buttons.
  await page.waitForResponse((response) => response.url().endsWith("/api/incoming-call"));
  await expect(ringing(page)).toHaveCount(0);
  await expect(inside(page)).toHaveCount(0);
});

test("stops when the call is answered, declined or ended elsewhere", async ({ page, username }) => {
  const { ravi, meera, groupId } = await trio(username);
  await signIn(page, username, "/profile");
  for (const elsewhere of ["joinAs", "declineAs"] as const) {
    const callId = await gateway("callAs", groupId, ravi);
    await expect(ringing(page)).toBeVisible();
    await gateway(elsewhere, groupId, callId, username);
    await expect(ringing(page)).toHaveCount(0);
    await expect(page).toHaveTitle(/^Profile/);
    await gateway("endCallAs", groupId, callId, ravi);
  }
  const callId = await gateway("callAs", groupId, ravi);
  await expect(ringing(page)).toBeVisible();
  // Somebody else's answer changes nothing here.
  const later = page.waitForResponse((response) => response.url().endsWith("/api/incoming-call"));
  await gateway("declineAs", groupId, callId, meera);
  await later;
  await expect(ringing(page)).toBeVisible();
  await gateway("endCallAs", groupId, callId, ravi);
  await expect(ringing(page)).toHaveCount(0);
});

test("is above an open dialog, never answers while somebody types, and keeps what was typed", async ({ page, username }) => {
  const { ravi, groupId } = await trio(username);
  await signIn(page, username, `/groups/${groupId}`);
  await page.getByRole("button", { name: "Report Ravi" }).click();
  const details = page.getByLabel("What happened?");
  await details.fill("He shou");
  const callId = await gateway("callAs", groupId, ravi);
  await expect(ringing(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("Escape");
  await expect(ringing(page)).toBeVisible();
  expect((await gateway("inCall", groupId, callId, username))?.status).toBe("PARTICIPANT_STATUS_RINGING");
  await ringing(page).getByRole("button", { name: "Decline" }).click();
  await expect(ringing(page)).toHaveCount(0);
  await expect(details).toBeFocused();
  await expect(details).toHaveValue("He shou");
  expect((await gateway("inCall", groupId, callId, username))?.status).toBe("PARTICIPANT_STATUS_DECLINED");
});

test("does not ring in a call, and rings again on the page of one that has ended", async ({ page, username }) => {
  const { ravi, groupId } = await trio(username);
  const other = await gateway("createGroup", "Book club", [ravi, username]);
  const first = await gateway("callAs", groupId, ravi);
  await signIn(page, username, "/profile");
  await ringing(page).getByRole("button", { name: "Accept" }).click();
  await expect(inside(page)).toBeVisible();
  let asked = 0;
  page.on("request", (request) => { if (request.url().endsWith("/api/incoming-call")) asked += 1; });
  await gateway("callAs", other, ravi);
  await page.waitForTimeout(4_000); // Longer than the time between two looks.
  expect(asked).toBe(0);
  await expect(ringing(page)).toHaveCount(0);
  await gateway("endCallAs", groupId, first, ravi);
  await expect(page.getByText("The call has ended.")).toBeVisible();
  await expect(ringing(page)).toContainText("Book club");
});

test("plays a sound while it rings", async ({ page, username }) => {
  const { ravi, groupId } = await trio(username);
  await page.addInitScript(() => {
    const start = OscillatorNode.prototype.start;
    const played = { notes: 0 };
    Object.assign(window, { played });
    OscillatorNode.prototype.start = function (...when) { played.notes += 1; return start.apply(this, when); };
  });
  const notes = () => page.evaluate(() => (window as unknown as { played: { notes: number } }).played.notes);
  await signIn(page, username, "/profile");
  await page.getByRole("heading", { name: "Profile" }).first().click(); // Browsers want one press on the page first.
  expect(await notes()).toBe(0);
  const callId = await gateway("callAs", groupId, ravi);
  await expect.poll(notes).toBeGreaterThanOrEqual(8);
  await gateway("endCallAs", groupId, callId, ravi);
  await expect(ringing(page)).toHaveCount(0);
  const before = await notes();
  await page.waitForTimeout(3_500); // Longer than the time between two rings.
  expect(await notes()).toBe(before);
});
