import type { Page } from "@playwright/test";
import { landscape } from "../fakes/png.ts";
import { expect, gateway, signIn, test } from "./fixtures";

const STORAGE = "http://127.0.0.1:4301/**";
const picture = (seed = 1) => ({ name: "lake.png", mimeType: "image/png", buffer: landscape(seed) });

async function openAlbum(page: Page, username: string) {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-other`, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, `${username}-other`]);
  await signIn(page, username, `/groups/${groupId}/photos`);
  return groupId;
}
const photos = (page: Page) => page.getByRole("button", { name: /^Open: / });
const add = (page: Page) => page.getByRole("button", { name: "Add photos" });

test("uploads a photo straight to storage, once, also on a double click", async ({ page, username }) => {
  const groupId = await openAlbum(page, username);
  const sent: { url: string; headers: Record<string, string> }[] = [];
  page.on("request", (request) => { if (request.method() === "PUT") sent.push({ url: request.url(), headers: request.headers() }); });
  await page.getByLabel("Photos", { exact: true }).setInputFiles(picture());
  await add(page).dblclick();
  await expect(page.getByText("Your photo was added.")).toBeVisible();
  await expect(photos(page)).toHaveCount(1);
  await expect(page.getByLabel("Photos", { exact: true })).toHaveValue("");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.url).toMatch(/^http:\/\/127\.0\.0\.1:4301\/circleup-media\/incoming\//);
  expect(sent[0]!.headers).not.toHaveProperty("authorization");
  expect(sent[0]!.headers).not.toHaveProperty("x-csrf-token");
  expect(await gateway("reservedIn", groupId)).toBe(0);
});

test("refuses a wrong type, an empty file and a file that is too large before sending anything", async ({ page, username }) => {
  await openAlbum(page, username);
  let requests = 0;
  page.on("request", (request) => { if (request.method() !== "GET") requests += 1; });
  const field = page.getByLabel("Photos", { exact: true });
  await add(page).click();
  await expect(field).toHaveAccessibleDescription(/Choose a photo\./);
  await field.setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await add(page).click();
  await expect(field).toHaveAccessibleDescription(/Choose a JPEG, PNG or WebP picture/);
  await field.setInputFiles({ name: "empty.png", mimeType: "image/png", buffer: Buffer.alloc(0) });
  await add(page).click();
  await expect(field).toHaveAccessibleDescription(/This file is empty/);
  await field.setInputFiles({ name: "large.png", mimeType: "image/png", buffer: Buffer.alloc(10_000_001) });
  await add(page).click();
  await expect(field).toHaveAccessibleDescription(/10,000,001 bytes/);
  await expect(field).toBeFocused();
  expect(requests).toBe(0);
});

test("explains a file that only claims to be a picture", async ({ page, username }) => {
  const groupId = await openAlbum(page, username);
  await page.getByLabel("Photos", { exact: true }).setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await add(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "not a complete JPEG, PNG or WebP picture" })).toBeVisible();
  await expect(photos(page)).toHaveCount(0);
  expect(await gateway("reservedIn", groupId)).toBe(0);
});

test("explains a full album and keeps what was chosen", async ({ page, username }) => {
  const groupId = await openAlbum(page, username);
  await gateway("setStorageLimit", groupId, 100);
  await page.getByLabel("Photos", { exact: true }).setInputFiles(picture());
  await add(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "not enough space left" })).toBeVisible();
  await expect(page.getByLabel("Photos", { exact: true })).toHaveValue(/lake\.png$/);
  await gateway("setStorageLimit", groupId, 1_000_000_000);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Your photo was added.")).toBeVisible();
});

test("gets a new link when the first has expired", async ({ page, username }) => {
  const groupId = await openAlbum(page, username);
  await gateway("setLinkLifetime", username, 0);
  let puts = 0;
  // The first link has expired. The next one works again.
  await page.route(STORAGE, async (route) => {
    if (route.request().method() === "PUT" && (puts += 1) === 1) await gateway("setLinkLifetime", username, null);
    await route.continue();
  });
  await page.getByLabel("Photos", { exact: true }).setInputFiles(picture());
  await add(page).click();
  await expect(page.getByText("Your photo was added.")).toBeVisible();
  expect(puts).toBe(2);
  expect(await gateway("reservedIn", groupId)).toBe(0);
});

test("continues after a lost connection without a second photo", async ({ page, username }) => {
  const groupId = await openAlbum(page, username);
  let puts = 0;
  await page.route(STORAGE, (route) => (route.request().method() === "PUT" && (puts += 1) === 1 ? route.abort("connectionreset") : route.continue()));
  await page.getByLabel("Photos", { exact: true }).setInputFiles(picture());
  await add(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Check your connection" })).toBeVisible();
  // The answer to the last step is lost too, although the photo was published.
  await gateway("failNext", username, "completeUpload", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Your photo was added.")).toBeVisible();
  await expect(photos(page)).toHaveCount(1);
  expect(puts).toBe(2);
  expect(await gateway("reservedIn", groupId)).toBe(0);
});

test("cancels a running upload and gives the space back", async ({ page, username }) => {
  const groupId = await openAlbum(page, username);
  await page.route(STORAGE, async (route) => { if (route.request().method() !== "PUT") await route.continue(); }); // Never finishes.
  await page.getByLabel("Photos", { exact: true }).setInputFiles(picture());
  await add(page).click();
  await expect(page.getByText("Uploading…")).toBeVisible();
  await expect(page.getByLabel("Photos", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("The upload was cancelled.")).toBeVisible();
  expect(await gateway("reservedIn", groupId)).toBe(0);
  await expect(add(page)).toBeEnabled();
});

test("explains a membership that ended, and offers no upload in an inactive group", async ({ page, username }) => {
  const groupId = await openAlbum(page, username);
  await gateway("failNext", username, "createUpload", { status: 403, reason: "NOT_A_MEMBER" });
  await page.getByLabel("Photos", { exact: true }).setInputFiles(picture());
  await add(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "You are not a member of this group." })).toBeVisible();
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_RESTRICTED");
  await page.reload();
  await expect(page.getByText("Photos can be added while the group is active.")).toBeVisible();
  await expect(add(page)).toBeHidden();
});

test("adds several photos at once, the newest at the bottom, and only one of them is refused", async ({ page, username }) => {
  await openAlbum(page, username);
  const field = page.getByLabel("Photos", { exact: true });
  await field.setInputFiles(Array.from({ length: 8 }, (_, i) => picture(i)));
  await add(page).click();
  await expect(page.getByText("Your 8 photos were added.")).toBeVisible();
  await expect(photos(page)).toHaveCount(8);
  await expect(photos(page).last()).toBeInViewport();
  expect(await page.getByRole("region", { name: "Album" }).evaluate((box) => box.scrollTop)).toBeGreaterThan(0);

  await field.setInputFiles([picture(9), { name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not a picture") }, picture(10)]);
  await add(page).click();
  await expect(page.getByText("2 of 3 photos were added. Not added: fake.png.")).toBeVisible();
  await expect(photos(page)).toHaveCount(10);
});

test("gives a photo a caption, and leaves the others without one", async ({ page, username }) => {
  await openAlbum(page, username);
  const file = (name: string, seed: number) => ({ ...picture(seed), name });
  await page.getByLabel("Photos", { exact: true }).setInputFiles([file("lake.png", 1), file("ridge.png", 2)]);
  const chosen = page.getByRole("list", { name: "Chosen photos" });
  await expect(chosen.locator("img")).toHaveCount(2);
  await page.getByLabel("Caption for lake.png, optional").fill("  At the lake ");
  await add(page).click();
  await expect(page.getByText("Your 2 photos were added.")).toBeVisible();
  await expect(chosen).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open: At the lake", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Open: Photo by / })).toHaveCount(1);
});

test("goes on with the rest after a lost connection", async ({ page, username }) => {
  await openAlbum(page, username);
  let puts = 0;
  await page.route(STORAGE, (route) => (route.request().method() === "PUT" && (puts += 1) === 2 ? route.abort("connectionreset") : route.continue()));
  await page.getByLabel("Photos", { exact: true }).setInputFiles([picture(1), picture(2), picture(3)]);
  await add(page).click();
  await expect(page.getByText("1 of 3 photos was added.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Your 2 photos were added.")).toBeVisible();
  await expect(photos(page)).toHaveCount(3);
});
