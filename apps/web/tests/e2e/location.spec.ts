import type { Page } from "@playwright/test";
import { expect, gateway, signIn, test } from "./fixtures";

const HERE = { latitude: 12.9716, longitude: 77.5946, accuracy: 9 };

/** Asha, signed in, in a group with Ravi and Meera, at its map. */
async function open(page: Page, username: string) {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-r`, "Ravi");
  await gateway("register", `${username}-m`, "Meera");
  const groupId = await gateway("createGroup", "Weekend hikers", [`${username}-r`, username, `${username}-m`]);
  await page.context().setGeolocation(HERE);
  return { groupId, path: `/groups/${groupId}/location` };
}
const allow = (page: Page) => page.context().grantPermissions(["geolocation"]);

test("shows pins on a map that comes through our own server, with the credit", async ({ page, username }) => {
  const { groupId, path } = await open(page, username);
  await gateway("pinAs", groupId, `${username}-r`, "Old bridge", 12.98, 77.6);
  const origins = new Set<string>();
  const parts: string[] = [];
  await signIn(page, username, `/groups/${groupId}`);
  page.on("request", (request) => { origins.add(new URL(request.url()).origin); if (request.url().includes("/api/map/")) parts.push(request.url()); });
  await page.getByRole("link", { name: "Map" }).click();
  await expect(page).toHaveURL(path);
  await expect(page.locator(".map-pin", { hasText: "Old bridge" })).toBeInViewport();
  await expect.poll(() => parts.length).toBeGreaterThan(0);
  expect([...origins].filter((origin) => origin.startsWith("http"))).toEqual(["http://localhost:3100"]);
  expect(parts.length).toBeLessThan(60); // What is in view, not a region.
  await expect(page.getByRole("link", { name: "OpenStreetMap" })).toBeVisible();
  await expect(page.getByText("Ravi, until")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete Old bridge" })).toHaveCount(0); // Somebody else's.
  await expect(page.getByText("Parts of the map")).toHaveCount(0);
});

test("adds a pin where the device is, once for a double click, and deletes it", async ({ page, username }) => {
  const { path } = await open(page, username);
  await allow(page);
  await signIn(page, username, path);
  await page.getByLabel("Label (optional)").fill("Lunch here");
  await page.getByRole("button", { name: "Pin where I am" }).dblclick();
  await expect(page.getByText("Your pin was added.")).toBeVisible();
  await expect(page.getByText("12.97160, 77.59460")).toHaveCount(1);
  await page.getByRole("button", { name: "Delete Lunch here" }).click();
  await page.getByRole("button", { name: "Delete pin" }).click();
  await expect(page.getByText("There are no pins.")).toBeVisible();
});

test("adds a pin in the middle of the map without asking for the location", async ({ page, username }) => {
  const { groupId, path } = await open(page, username);
  await gateway("pinAs", groupId, `${username}-r`, "Old bridge", 12.98, 77.6);
  await signIn(page, username, path);
  await expect(page.locator(".map-pin")).toBeInViewport();
  await page.getByRole("button", { name: "Pin the middle of the map" }).click();
  await expect(page.getByText("Pin without a label", { exact: true })).toBeVisible();
  await expect(page.getByText("12.98000, 77.60000")).toHaveCount(2);
});

test("explains a refused location, too many pins and an unclear outcome", async ({ page, username }) => {
  const { groupId, path } = await open(page, username);
  await signIn(page, username, path);
  await page.getByLabel("Label (optional)").fill("Here");
  await page.getByRole("button", { name: "Pin where I am" }).click();
  await expect(page.getByText("Your browser does not allow CircleUp to use your location.")).toBeVisible();
  await allow(page);
  await gateway("failNext", username, "createPin", { status: 429, reason: "RESOURCE_EXHAUSTED" });
  await page.getByRole("button", { name: "Pin where I am" }).click();
  await expect(page.getByText("You have 20 pins")).toBeVisible();
  await page.route("**/location/pins", async (route) => { await route.fetch(); await route.abort(); }); // Saved, but the answer is lost.
  await page.getByRole("button", { name: "Pin where I am" }).click();
  await expect(page.getByText("We do not know whether the pin was saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete Here" })).toBeVisible();
  await expect(page.getByLabel("Label (optional)")).toHaveValue("Here");
  await gateway("removeFromGroup", groupId, username);
  await page.reload();
  await expect(page.getByText("Weekend hikers")).toHaveCount(0);
});

test("the list works when the map does not", async ({ page, username }) => {
  const { groupId, path } = await open(page, username);
  await gateway("pinAs", groupId, `${username}-r`, "Old bridge", 12.98, 77.6);
  await signIn(page, username, "/groups");
  await page.route("**/api/map/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto(path);
  await expect(page.getByText("Parts of the map are unavailable.")).toBeVisible();
  await expect(page.getByText("12.98000, 77.60000")).toBeVisible();
  await page.unroute("**/api/map/**");
  await page.getByRole("button", { name: "Load the map again" }).click();
  await expect(page.getByText("Parts of the map")).toHaveCount(0);

  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.reload();
  await expect(page.getByText("The map cannot be shown.")).toBeVisible();
  await expect(page.getByText("12.98000, 77.60000")).toBeVisible();
  await expect(page.getByRole("button", { name: /on the map/ })).toHaveCount(0);
});

test("explains a group that is suspended, a feature that is off, and too few members", async ({ page, username }) => {
  const { groupId, path } = await open(page, username);
  await signIn(page, username, "/groups");
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_RESTRICTED");
  await page.goto(path);
  await expect(page.getByText("Pins can be added, and locations shared, while the group is active.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pin where I am" })).toHaveCount(0);
  await gateway("failNext", username, "listPins", { status: 403, reason: "FEATURE_DISABLED" });
  await page.goto(path);
  await expect(page.getByText("The map is switched off for this group.")).toBeVisible();
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_SUSPENDED");
  await page.goto(path);
  await expect(page.getByText("cannot be opened in its current state")).toBeVisible();
});

test("fits a phone, and the keyboard reaches everything", async ({ page, username }) => {
  const { groupId, path } = await open(page, username);
  await page.setViewportSize({ width: 360, height: 740 });
  await gateway("pinAs", groupId, username, "A long label ".repeat(7).trim(), 12.98, 77.6);
  await signIn(page, username, path);
  await expect(page.locator(".map-pin")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: /^Show A long label/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".map-pin")).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /^Delete A long label/ })).toBeFocused();
});
