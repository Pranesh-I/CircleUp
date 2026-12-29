import type { Page } from "@playwright/test";
import { expect, gateway, isReady, signIn, test } from "./fixtures";

const HERE = { latitude: 12.9716, longitude: 77.5946, accuracy: 9 };
const RAVI = "12.98000, 77.60000";

/** Asha, signed in, at the map of a group with Ravi and Meera. */
async function open(page: Page, username: string, withLocation = true) {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-r`, "Ravi");
  await gateway("register", `${username}-m`, "Meera");
  const groupId = await gateway("createGroup", "Weekend hikers", [`${username}-r`, username, `${username}-m`]);
  await page.context().setGeolocation(HERE);
  if (withLocation) await page.context().grantPermissions(["geolocation"]);
  await signIn(page, username, `/groups/${groupId}/location`);
  return groupId;
}
async function share(page: Page) {
  await page.getByLabel("Show my location to everybody in Weekend hikers").check();
  await page.getByRole("button", { name: "Start sharing" }).click();
  await expect(page.getByText("You share your location with Weekend hikers")).toBeVisible();
}

test("shares only after consent, sends while other pages are open, and stops", async ({ page, username }) => {
  const groupId = await open(page, username);
  await page.getByRole("button", { name: "Start sharing" }).click();
  await expect(page.getByText("Agree first")).toBeVisible();
  expect((await gateway("sharedBy", groupId, username)).isActive).toBe(false);

  let starts = 0;
  page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/location/sessions")) starts += 1; });
  await page.getByLabel("4 hours").check();
  await page.getByLabel("Show my location to everybody in Weekend hikers").check();
  await page.getByRole("button", { name: "Start sharing" }).dblclick();
  await expect(page.getByText("You share your location with Weekend hikers")).toBeVisible();
  expect(starts).toBe(1);
  await expect.poll(async () => (await gateway("sharedBy", groupId, username)).position?.latitude).toBe(HERE.latitude);
  await expect(page.locator(".map-person", { hasText: "Asha (you)" })).toBeVisible();
  await expect(page.getByText("12.97160, 77.59460, within 9 m")).toBeVisible();

  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page).toHaveURL("/profile");
  await page.context().setGeolocation({ ...HERE, latitude: 13.5 });
  await expect.poll(async () => (await gateway("sharedBy", groupId, username)).position?.latitude).toBe(13.5);
  await page.getByRole("button", { name: "Stop sharing with Weekend hikers" }).click();
  await expect(page.getByText("You share your location")).toHaveCount(0);
  expect((await gateway("sharedBy", groupId, username)).isActive).toBe(false);
});

test("after a reload it says that sharing goes on, but sends only when asked", async ({ page, username }) => {
  const groupId = await open(page, username);
  await share(page);
  await expect.poll(async () => (await gateway("sharedBy", groupId, username)).position?.latitude).toBe(HERE.latitude);
  await page.context().setGeolocation({ ...HERE, latitude: 14 });
  let positions = 0;
  await page.reload();
  page.on("request", (request) => { if (request.url().endsWith("/positions")) positions += 1; });
  await expect(page.getByText("This page does not send it.")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(positions).toBe(0);
  await page.getByRole("button", { name: "Send my location to Weekend hikers from this device" }).click();
  await expect.poll(async () => (await gateway("sharedBy", groupId, username)).position?.latitude).toBe(14);
});

test("a device that lies still repeats its position until sharing is stopped", async ({ page, username }) => {
  await open(page, username);
  let positions = 0;
  page.on("requestfinished", (request) => { if (request.url().endsWith("/positions")) positions += 1; });
  await page.clock.install();
  await page.reload();
  await share(page);
  await page.clock.runFor(10_000);
  await expect.poll(() => positions).toBeGreaterThan(0);
  const before = positions;
  await page.clock.runFor(75_000);
  await expect.poll(() => positions).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Stop sharing with Weekend hikers" }).click();
  await expect(page.getByText("You share your location")).toHaveCount(0);
  const after = positions;
  await page.clock.runFor(180_000);
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page).toHaveURL("/profile");
  expect(positions).toBe(after);
});

test("without permission of the browser nothing starts", async ({ page, username }) => {
  const groupId = await open(page, username, false);
  await page.getByLabel("Show my location to everybody in Weekend hikers").check();
  await page.getByRole("button", { name: "Start sharing" }).click();
  await expect(page.getByText("Your browser does not allow CircleUp to use your location.")).toBeVisible();
  expect((await gateway("sharedBy", groupId, username)).isActive).toBe(false);
});

test("says so when positions cannot be sent, and continues afterwards", async ({ page, username }) => {
  const groupId = await open(page, username);
  await page.route("**/positions", (route) => route.abort());
  await share(page);
  await expect(page.getByText("We could not reach CircleUp.")).toBeVisible();
  await page.unroute("**/positions");
  await expect.poll(async () => (await gateway("sharedBy", groupId, username)).position?.latitude).toBe(HERE.latitude);
  await expect(page.getByText("We could not reach CircleUp.")).toHaveCount(0);
  await gateway("endSharing", groupId, username); // Ended by the server: the next position is refused.
  await page.context().setGeolocation({ ...HERE, latitude: 13 });
  await expect(page.getByText("You share your location")).toHaveCount(0);
});

test("a lost answer to starting shows that sharing goes on", async ({ page, username }) => {
  await open(page, username);
  await page.route("**/location/sessions", async (route) => { await route.fetch(); await route.abort(); });
  await page.getByLabel("Show my location to everybody in Weekend hikers").check();
  await page.getByRole("button", { name: "Start sharing" }).click();
  await expect(page.getByText("You share your location with Weekend hikers")).toBeVisible();
});

test("signing out stops sharing first", async ({ page, username }) => {
  const groupId = await open(page, username);
  await share(page);
  await gateway("failNext", username, "stopSharing", { status: 503, reason: "UNAVAILABLE" });
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("We could not stop sharing your location.")).toBeVisible();
  await page.getByRole("button", { name: "Stop sharing with Weekend hikers" }).click();
  await expect(page.getByText("You share your location")).toHaveCount(0);
  expect((await gateway("sharedBy", groupId, username)).isActive).toBe(false);
});

test("signing out ends an active sharing in one step", async ({ page, username }) => {
  const groupId = await open(page, username);
  await share(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  expect((await gateway("sharedBy", groupId, username)).isActive).toBe(false);
});

test("signing out on all devices stops sharing first, and goes on without that at the second press", async ({ page, username }) => {
  await open(page, username);
  await share(page);
  await gateway("failNext", username, "stopSharing", { status: 503, reason: "UNAVAILABLE" });
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByRole("button", { name: "Sign out on all devices" }).click();
  const confirm = page.getByRole("button", { name: "Sign out everywhere" });
  await confirm.click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("We could not stop sharing your location");
  expect(await gateway("sent", username, "revokeMySessions")).toBe(0);
  await confirm.click();
  await expect(page).toHaveURL("/");
  expect(await gateway("sent", username, "revokeMySessions")).toBe(1);
});

test("follows others live, and forgets everything within five seconds of a removal", async ({ page, username }) => {
  const groupId = await open(page, username);
  await expect(page.getByText("Nobody shares their location now.")).toBeVisible();
  await gateway("shareAs", groupId, `${username}-r`, 12.98, 77.6);
  await expect(page.getByText(RAVI)).toBeVisible();
  await expect(page.locator(".map-person", { hasText: "Ravi" })).toBeInViewport();
  await gateway("shareAs", groupId, `${username}-m`, 12.99, 77.61);
  await gateway("shareAs", groupId, `${username}-r`, 12.985, 77.605);
  await expect(page.getByText("12.98500, 77.60500")).toBeVisible();
  await gateway("endSharing", groupId, `${username}-m`);
  await expect(page.locator(".map-person")).toHaveCount(1);

  await gateway("removeFromGroup", groupId, username);
  await expect(page.getByText("12.98500, 77.60500")).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator(".map-person")).toHaveCount(0, { timeout: 1 });
  await expect(page.getByText("Weekend hikers")).toHaveCount(0); // The page itself is closed now.
});

test("shows nobody while the connection is silent, and continues afterwards", async ({ page, username }) => {
  const groupId = await open(page, username);
  await gateway("shareAs", groupId, `${username}-r`, 12.98, 77.6);
  await expect(page.getByText(RAVI)).toBeVisible();
  await gateway("silence", username);
  await expect(page.getByText(RAVI)).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator(".map-person")).toHaveCount(0);
  await gateway("silence", username, false);
  await expect(page.getByText(RAVI)).toBeVisible();
});

test("a tab in the background keeps neither a connection nor positions", async ({ page, username }) => {
  const groupId = await open(page, username);
  await gateway("shareAs", groupId, `${username}-r`, 12.98, 77.6);
  await expect(page.getByText(RAVI)).toBeVisible();
  const turn = (state: string) => page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { value, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
  await turn("hidden");
  await expect(page.getByText(RAVI)).toHaveCount(0);
  await expect.poll(() => gateway("watching", username)).toBe(0);
  await turn("visible");
  await expect(page.getByText(RAVI)).toBeVisible();
});

test("eight open maps leave connections for everything else", async ({ page, username }) => {
  const groupId = await open(page, username);
  await gateway("shareAs", groupId, `${username}-r`, 12.98, 77.6);
  await expect(page.getByText(RAVI)).toBeVisible();
  const tabs = [page];
  for (let i = 0; i < 7; i += 1) {
    const tab = await page.context().newPage();
    await tab.goto(`/groups/${groupId}/location`);
    await expect(tab.getByText(RAVI)).toBeVisible();
    tabs.push(tab);
  }
  await expect.poll(() => gateway("watching", username)).toBe(3);
  for (const old of tabs.slice(0, 5)) await expect(old.getByText("open in other tabs")).toBeVisible();
  // The first one still works, and can take over.
  await page.getByLabel("Label (optional)").fill("Lunch");
  await page.getByRole("button", { name: "Pin where I am" }).click();
  await expect(page.getByText("Your pin was added.")).toBeVisible();
  await page.getByRole("button", { name: "Show them here" }).click();
  await expect(page.getByText(RAVI)).toBeVisible();
  await expect(tabs[5]!.getByText("open in other tabs")).toBeVisible();
  await expect.poll(() => gateway("watching", username)).toBe(3);
});

test("sharing fits a phone, and pages work when Location does not answer", async ({ page, username }) => {
  await open(page, username);
  await page.setViewportSize({ width: 360, height: 740 });
  await share(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await gateway("failNext", username, "listMySharing", { status: 503, reason: "UNAVAILABLE" });
  await page.goto("/groups");
  await isReady(page);
  await expect(page.getByRole("link", { name: "Weekend hikers" })).toBeVisible();
});

test("faces that would cover each other become one marker, which leads to the list", async ({ page, username }) => {
  const groupId = await open(page, username);
  await gateway("shareAs", groupId, `${username}-r`, 12.9716, 77.5946);
  await gateway("shareAs", groupId, `${username}-m`, 12.9717, 77.5947);
  const crowd = page.locator(".map-crowd");
  await expect(crowd).toHaveText("22 people"); // The number in the circle, and the label.
  await expect(page.locator(".map-person")).toHaveCount(1);
  await crowd.click();
  await expect(page.getByRole("listitem").filter({ hasText: "Meera" })).toBeInViewport();
});
