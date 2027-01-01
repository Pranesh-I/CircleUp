import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { landscape } from "../fakes/png.ts";
import { expect, gateway, hold, signIn, test } from "./fixtures";

const STORAGE = "http://127.0.0.1:4301/**";

async function album(username: string, captions: string[] = []) {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-other`, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, `${username}-other`]);
  const photoIds: string[] = [];
  for (const [i, caption] of captions.entries()) photoIds.push(await gateway("addPhoto", groupId, `${username}-other`, caption, i));
  return { groupId, photoIds, path: `/groups/${groupId}/photos` };
}
/** The picture is really shown, not only an element for it. */
const shown = (page: Page, name: string) => expect.poll(() => page.getByRole("button", { name: `Open: ${name}` }).locator("img")
  .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth))).toEqual([320]);

test("shows previews, opens a photo and downloads it", async ({ page, username }) => {
  const { groupId } = await album(username, ["Lake view", ""]);
  const links: string[] = [];
  page.on("request", (request) => { if (request.url().includes("X-Amz-Signature")) links.push(request.url()); });
  await signIn(page, username, `/groups/${groupId}`);
  await page.getByRole("link", { name: "Photos" }).click();
  await shown(page, "Lake view");
  await shown(page, "Photo by Ravi");
  await expect(page.getByText(/^[\d.]+ kB of 1 GB used$/)).toBeVisible();

  await page.getByRole("button", { name: "Open: Lake view" }).press("Enter");
  const viewer = page.getByRole("dialog", { name: "Lake view" });
  await expect(viewer.getByRole("img", { name: "Lake view" })).toBeVisible();
  await expect(viewer).toContainText("320 × 240 pixels");
  const [download] = await Promise.all([page.waitForEvent("download"), viewer.getByRole("button", { name: "Download" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^circleup-[\w]{8}\.png$/);
  expect((await readFile(await download.path())).equals(landscape(0))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(page.getByRole("button", { name: "Open: Lake view" })).toBeFocused();

  // A link is a password for one object: it is nowhere but in the request itself.
  expect(links.length).toBeGreaterThan(0);
  const kept = await page.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }, document.cookie]));
  expect(kept).not.toContain("X-Amz");
});

test("replaces a link that has expired", async ({ page, username }) => {
  const { path } = await album(username, ["Lake view"]);
  await gateway("setLinkLifetime", username, 0);
  await signIn(page, username, path);
  await expect(page.getByText("Preview not available")).toBeVisible();
  await page.getByRole("button", { name: "Open: Lake view" }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByRole("alert")).toContainText("could not be loaded");
  await viewer.getByRole("button", { name: "Download" }).click();
  await expect(viewer.getByText("The download did not finish.")).toBeVisible();

  await gateway("setLinkLifetime", username, null);
  await viewer.getByRole("button", { name: "Try again" }).click();
  await expect(viewer.getByRole("img", { name: "Lake view" })).toBeVisible();
  await Promise.all([page.waitForEvent("download"), viewer.getByRole("button", { name: "Download" }).click()]);
  await viewer.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Load the preview again: Lake view" }).click();
  await shown(page, "Lake view");
});

test("recovers by itself when the connection fails once", async ({ page, username }) => {
  const { path } = await album(username, ["Lake view"]);
  let failed = 0;
  await page.route(STORAGE, (route) => ((failed += 1) === 1 ? route.abort("connectionreset") : route.continue()));
  await signIn(page, username, path);
  await shown(page, "Lake view");
  expect(failed).toBe(2);
});

test("a second click does not start a second download", async ({ page, username }) => {
  const { path } = await album(username, ["Lake view"]);
  await signIn(page, username, path);
  await shown(page, "Lake view");
  await page.getByRole("button", { name: "Open: Lake view" }).click();
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
  let asked = 0;
  page.on("request", (request) => { if (request.url().endsWith("/download-url")) asked += 1; });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).dblclick()]);
  await download.path();
  expect(asked).toBe(1);
});

test("explains a photo that was deleted and a membership that ended", async ({ page, username }) => {
  const { groupId, photoIds, path } = await album(username, ["Lake view", "Last light"]);
  await signIn(page, username, path);
  await shown(page, "Lake view");
  await gateway("deletePhoto", groupId, photoIds[0]!);
  await page.getByRole("button", { name: "Open: Lake view" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This photo was deleted." })).toBeVisible();
  await page.keyboard.press("Escape");
  await gateway("removeFromGroup", groupId, username);
  await page.getByRole("button", { name: "Open: Last light" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You are not a member of this group." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("shows a preview as soon as it is ready", async ({ page, username }) => {
  const { groupId, path } = await album(username, ["Lake view"]);
  await gateway("holdThumbnails", groupId, true);
  await signIn(page, username, path);
  await expect(page.getByText("Preview is being prepared")).toBeVisible();
  await gateway("holdThumbnails", groupId, false);
  await shown(page, "Lake view");
});

test("explains an empty album, a feature that is off and a suspended group", async ({ page, username }) => {
  const { groupId, path } = await album(username);
  await signIn(page, username, path);
  await expect(page.getByText("There are no photos yet.")).toBeVisible();
  await gateway("failNext", username, "listPhotos", { status: 422, reason: "FEATURE_DISABLED" });
  await page.reload();
  await expect(page.getByText("Photos are switched off for this group.")).toBeVisible();
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_SUSPENDED");
  await page.reload();
  await expect(page.getByText("cannot be opened in its current state")).toBeVisible();
});

test("pages through a large album on a phone", async ({ page, username }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { path } = await album(username, Array.from({ length: 25 }, (_, i) => `Photo ${i + 1}`));
  await signIn(page, username, path);
  await shown(page, "Photo 25");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("link", { name: "Older photos" }).click();
  await shown(page, "Photo 1");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
});

test("the owner deletes a photo after a question, and its space becomes free", async ({ page, username }) => {
  const { path } = await album(username, ["Lake view", "Last light"]);
  await signIn(page, username, path);
  const used = page.getByText(/ of 1 GB used$/);
  const before = await used.textContent();
  await page.getByRole("button", { name: "Open: Lake view" }).click();
  const viewer = page.getByRole("dialog", { name: "Lake view" });
  const question = page.getByRole("dialog", { name: "Delete this photo?" });
  await viewer.getByRole("button", { name: "Delete photo" }).click();
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toBeHidden();
  await expect(viewer).toBeVisible();

  await viewer.getByRole("button", { name: "Delete photo" }).click();
  await hold(question.getByRole("button", { name: "Delete" }));
  await expect(page.getByText("The photo was deleted.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open: Lake view" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open: Last light" })).toBeVisible();
  await expect(used).not.toHaveText(before!);

  await page.getByRole("button", { name: "Open: Last light" }).click();
  await page.getByRole("button", { name: "Delete photo" }).click();
  await hold(question.getByRole("button", { name: "Delete" }));
  await expect(page.getByText("There are no photos yet.")).toBeVisible();
  await expect(page.getByText("The photo was deleted.")).toBeVisible();
});

test("a member deletes only photos of their own, also one that is already gone", async ({ page, username }) => {
  const { groupId, path } = await album(username);
  await gateway("addPhoto", groupId, username, "By the owner", 0);
  const own = await gateway("addPhoto", groupId, `${username}-other`, "My own", 1);
  await signIn(page, `${username}-other`, path);
  await page.getByRole("button", { name: "Open: By the owner" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Download" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete photo" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Open: My own" }).click();
  await page.getByRole("button", { name: "Delete photo" }).click();
  await gateway("deletePhoto", groupId, own);
  await hold(page.getByRole("dialog", { name: "Delete this photo?" }).getByRole("button", { name: "Delete" }));
  await expect(page.getByText("The photo was deleted.")).toBeVisible();
});

test("a photo that could not be deleted stays, with the reason", async ({ page, username }) => {
  const { path } = await album(username, ["Lake view"]);
  await signIn(page, username, path);
  await page.getByRole("button", { name: "Open: Lake view" }).click();
  await page.getByRole("button", { name: "Delete photo" }).click();
  await gateway("failNext", username, "deletePhoto", { status: 403, reason: "PERMISSION_DENIED" });
  const question = page.getByRole("dialog", { name: "Delete this photo?" });
  await hold(question.getByRole("button", { name: "Delete" }));
  await expect(question.getByRole("alert")).toContainText("Only the person who added this photo");
  await hold(question.getByRole("button", { name: "Delete" }));
  await expect(page.getByText("The photo was deleted.")).toBeVisible();
});

test("a choice takes the complaint away, and a long file name stays inside the form", async ({ page, username }) => {
  const { path } = await album(username);
  await signIn(page, username, path);
  await page.getByRole("button", { name: "Add photos" }).click();
  const complaint = page.getByText("Choose a photo.", { exact: true });
  await expect(complaint).toBeVisible();
  await page.getByLabel("Photos", { exact: true }).setInputFiles({ name: `WhatsApp Image ${"2026-10-13 at 10.55.06 AM ".repeat(4)}.png`, mimeType: "image/png", buffer: landscape(1) });
  await expect(page.getByRole("list", { name: "Chosen photos" })).toBeVisible();
  await expect(complaint).toBeHidden();
  const overflow = await page.locator("form", { has: page.getByLabel("Photos", { exact: true }) })
    .evaluate((form) => [...form.querySelectorAll("*")].filter((one) => one.getBoundingClientRect().right > form.getBoundingClientRect().right + 1 && !one.matches("p.truncate *")).map((one) => one.tagName));
  expect(overflow).toEqual([]);
});

test("shows what the group did on this day", async ({ page, username }) => {
  const { groupId, path } = await album(username, ["Today"]);
  const week = new Date();
  week.setDate(week.getDate() - 7);
  await gateway("addPhoto", groupId, `${username}-other`, "Goa beach", 1, week.toISOString());
  await signIn(page, username, path);
  await expect(page.getByRole("button", { name: "Open: Today" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /1 week ago/ })).toHaveCount(0); // The group is younger than that.

  await gateway("setGroupCreated", groupId, "2020-01-01T00:00:00Z");
  await page.reload();
  const memory = page.locator("section").filter({ has: page.getByRole("heading", { name: "1 week ago 📸" }) });
  await expect(memory.getByRole("button", { name: "Open the photo: Goa beach" }).locator("img")).toBeVisible();
  await expect(memory.getByRole("listitem")).toHaveCount(1);
});
