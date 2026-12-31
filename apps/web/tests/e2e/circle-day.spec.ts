import type { Page } from "@playwright/test";
import { expect, gateway, signIn, test } from "./fixtures";

const HOUR = 60;
const BEACH = { name: "Marina Beach", latitude: 13.05, longitude: 80.2824 };
const day = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

/** Asha (`username`), Ravi and Meera, with an event that begins in an hour, or in `inMinutes`. */
async function beach(username: string, inMinutes = HOUR, options: object = {}) {
  const [ravi, meera] = [`${username}-r`, `${username}-m`];
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  await gateway("register", meera, "Meera");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi, meera]);
  const eventId = await gateway("addEvent", groupId, ravi, "Beach day", inMinutes, { place: BEACH, ...options });
  return { ravi, meera, groupId, eventId, path: `/groups/${groupId}/events/${eventId}` };
}
const who = (page: Page) => page.getByRole("list", { name: "Who is on the way" }).getByRole("listitem");
const answer = (page: Page) => page.getByRole("group", { name: "Your answer" }).getByRole("button", { pressed: true });

test("on the way with a shared location, near, and there: sharing stops by itself", async ({ page, username }) => {
  const { ravi, groupId, path } = await beach(username);
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 13.0686, longitude: 80.2824, accuracy: 9 }); // About 2.1 km north.
  await signIn(page, username, path);
  await expect(page.getByText("Nobody is on the way yet.")).toBeVisible();
  await page.getByRole("button", { name: "I’m on my way, share my location" }).dblclick();
  await expect(page.getByText("You share your location with Weekend hikers")).toBeVisible();
  await expect(who(page)).toContainText("Asha (you)On the way, 2.1 km away");
  await expect(answer(page)).toHaveText("Yes"); // Whoever sets off is coming.
  await expect(page.locator(".map-pin", { hasText: "Marina Beach" })).toBeVisible();
  await expect(page.locator(".map-person", { hasText: "Asha (you)" })).toBeVisible();
  // Somebody who shares for another reason is not on the way.
  await gateway("shareAs", groupId, ravi, 13.06, 80.28);
  await expect(page.locator(".map-person", { hasText: "Ravi" })).toHaveCount(0);

  await page.context().setGeolocation({ latitude: 13.0505, longitude: 80.2824, accuracy: 9 });
  await expect(who(page)).toContainText("Asha (you)Arrived");
  await expect(page.getByText("You share your location")).toHaveCount(0);
  expect((await gateway("sharedBy", groupId, username)).isActive).toBe(false);
});

test("without the map, by hand, and back after a mistake", async ({ page, username }) => {
  const { groupId, path } = await beach(username);
  await signIn(page, username, path);
  await page.getByRole("button", { name: "On my way, without the map" }).click();
  await expect(who(page)).toContainText("Asha (you)On the way. Left");
  expect((await gateway("sharedBy", groupId, username)).isActive).toBe(false);
  await page.getByRole("button", { name: "I’m here" }).click();
  await expect(who(page)).toContainText("Arrived");
  await page.getByRole("button", { name: "I’m not there yet" }).click();
  await expect(page.getByText("Nobody is on the way yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "I’m already here" })).toBeVisible();
});

test("without permission of the browser nobody is on the way", async ({ page, username }) => {
  const { path } = await beach(username);
  await signIn(page, username, path);
  await page.getByRole("button", { name: "I’m on my way, share my location" }).click();
  await expect(page.getByText("Your browser does not allow CircleUp to use your location.")).toBeVisible();
  await expect(page.getByText("Nobody is on the way yet.")).toBeVisible();
});

test("others arrive while the page is open, the first one first", async ({ page, username }) => {
  const { ravi, meera, groupId, eventId, path } = await beach(username);
  await signIn(page, username, path);
  await gateway("goAs", groupId, eventId, meera, "JOURNEY_STEP_ON_THE_WAY");
  await gateway("goAs", groupId, eventId, ravi, "JOURNEY_STEP_ARRIVED");
  await expect(who(page)).toHaveText([/^RRaviArrived|^RaviArrived|Ravi 🏁Arrived/, /MeeraOn the way/], { timeout: 20_000 });
});

test("a day that is far away only says what will be here", async ({ page, username }) => {
  const { path } = await beach(username, 48 * HOUR);
  await signIn(page, username, path);
  await expect(page.getByText("On the day of the event, this page shows who is on the way")).toBeVisible();
  await expect(page.getByRole("button", { name: /on my way/i })).toHaveCount(0);
});

test("afterwards it tells the story of the day", async ({ page, username }) => {
  const { ravi, meera, groupId, eventId, path } = await beach(username, HOUR, { endTime: day(2 * HOUR) });
  await gateway("goAs", groupId, eventId, ravi, "JOURNEY_STEP_ARRIVED");
  await gateway("goAs", groupId, eventId, username, "JOURNEY_STEP_ARRIVED");
  await gateway("addPhoto", groupId, meera, "Sunset", 1);
  await gateway("addPhoto", groupId, ravi, "", 2);
  await gateway("addPhoto", groupId, ravi, "Long ago", 3, day(-10 * 24 * HOUR));
  await gateway("addExpense", groupId, ravi, "Fish curry", "240000", [username, ravi]);
  await gateway("shiftEvent", groupId, eventId, 2 * HOUR + 1);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, username, path);
  const story = page.getByRole("region", { name: "The story of the day" });
  await expect(story).toContainText("2friends there");
  await expect(story).toContainText("2photos");
  await expect(story).toContainText("INR 2,400.00spent");
  await expect(story).toContainText("Ravi arrived first");
  await expect(page.getByRole("button", { name: "Open the photo: Sunset" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open the photo: Long ago" })).toHaveCount(0);
  await expect(page.getByText("Fish curry")).toBeVisible();
  await expect(page.getByText("Asha (you) → Ravi: INR 1,200.00")).toBeVisible();
  await expect(page.getByRole("button", { name: /on my way|here/i })).toHaveCount(0);
  await page.evaluate(() => { Object.defineProperty(navigator, "share", { value: undefined }); });
  await story.getByRole("button", { name: "Share the story" }).click();
  await expect(page.getByText("The story was copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("2 friends there, 2 photos, INR 2,400.00 spent.");
});

test("a meeting point is chosen on the map", async ({ page, username }) => {
  const { groupId } = await beach(username);
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 13.05, longitude: 80.2824, accuracy: 9 });
  await signIn(page, username, `/groups/${groupId}/events/new`);
  await page.getByLabel("Title").fill("Picnic");
  await page.getByLabel("Start", { exact: true }).fill(new Date(Date.now() + 26 * 3_600_000).toISOString().slice(0, 16));
  await page.getByRole("button", { name: "Choose on the map" }).click();
  await page.getByRole("button", { name: "Go to where I am" }).click();
  await expect(page.getByRole("button", { name: "Go to where I am" })).toBeEnabled();
  await page.getByRole("button", { name: "Meet at the cross" }).click();
  await expect(page.getByText(/Chosen: 13\.05\d+, 80\.28\d+/)).toBeVisible();
  await page.getByRole("button", { name: "Plan event" }).click();
  await expect(page.getByRole("heading", { name: "Picnic" })).toBeVisible();
  const stored = (await gateway("eventAsStored", groupId, page.url().split("/").pop()!)) as { place: { latitude: number } };
  expect(stored.place.latitude).toBeCloseTo(13.05, 3);
  await expect(page.getByRole("link", { name: "Directions in Google Maps" })).toHaveAttribute("href", /destination=13\.05/);
});
