import type { Page } from "@playwright/test";
import { landscape } from "../fakes/png.ts";
import { expect, gateway, signIn, test } from "./fixtures";

/** Load a page whose JavaScript is still on its way, as on a slow phone. Returns what lets it arrive. */
async function openWithoutScripts(page: Page, path: string): Promise<() => void> {
  let arrive!: () => void;
  const held = new Promise<void>((resolve) => { arrive = resolve; });
  await page.route("**/_next/static/**/*.js", async (route) => { await held; await route.continue(); });
  await page.goto(path, { waitUntil: "commit" });
  return arrive;
}

test("a form that is used before the page is ready loses nothing and sends nothing", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await signIn(page, username, "/groups/new");
  const documents: string[] = [];
  page.on("request", (request) => { if (request.isNavigationRequest()) documents.push(new URL(request.url()).pathname + new URL(request.url()).search); });
  const arrive = await openWithoutScripts(page, "/groups/new");
  await page.getByLabel("Name").fill("Weekend hikers");
  const create = page.getByRole("button", { name: "Create group" });
  await expect(create).toBeDisabled();
  await create.click({ force: true });
  await page.getByLabel("Name").press("Enter");
  arrive();
  await expect(create).toBeEnabled();
  await expect(page.getByLabel("Name")).toHaveValue("Weekend hikers");
  expect(documents).toEqual(["/groups/new"]); // Nothing entered was ever part of an address.
  await create.click();
  await expect(page.getByRole("heading", { name: "Invite people to Weekend hikers" })).toBeVisible();
});

test("a photo that is chosen before the page is ready can be added", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-other`, "Ravi");
  const path = `/groups/${await gateway("createGroup", "Weekend hikers", [username, `${username}-other`])}/photos`;
  await signIn(page, username, path);
  const arrive = await openWithoutScripts(page, path);
  await page.getByLabel("Photos", { exact: true }).setInputFiles({ name: "lake.png", mimeType: "image/png", buffer: landscape(1) });
  await page.getByRole("button", { name: "Add photos" }).click({ force: true });
  arrive();
  await page.getByRole("button", { name: "Add photos" }).click();
  await expect(page.getByText("Your photo was added.")).toBeVisible();
  await expect(page).toHaveURL(path);
});

test("an expense can only be entered once the page is ready, so that what it shows is what is saved", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-other`, "Ravi");
  const path = `/groups/${await gateway("createGroup", "Weekend hikers", [username, `${username}-other`])}/expenses/new`;
  await signIn(page, username, path);
  const arrive = await openWithoutScripts(page, path);
  const fields = page.locator("main form").locator("input, select, button");
  await expect(page.getByLabel("Currency")).toBeVisible();
  expect(await fields.count()).toBeGreaterThan(8);
  for (const field of await fields.all()) await expect(field).toBeDisabled();
  arrive();
  await page.getByLabel("Currency").selectOption("EUR"); // Waits until it can be used.
  await page.getByLabel("What was it for?").fill("Lunch");
  await page.getByLabel("Amount in EUR").fill("12.50");
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByRole("heading", { name: "Lunch" })).toBeVisible();
  await expect(page.getByText("EUR 12.50, paid by Asha")).toBeVisible();
});

test("an event can only be entered once the page is ready", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-other`, "Ravi");
  const path = `/groups/${await gateway("createGroup", "Weekend hikers", [username, `${username}-other`])}/events/new`;
  await signIn(page, username, path);
  const arrive = await openWithoutScripts(page, path);
  const fields = page.locator("main form").locator("input, select, textarea, button");
  await expect(page.getByLabel("Time zone")).toBeVisible();
  expect(await fields.count()).toBeGreaterThan(8);
  for (const field of await fields.all()) await expect(field).toBeDisabled();
  arrive();
  await expect(page.getByLabel("Time zone")).toBeEnabled();
});

/** Pages with forms, so that a new button cannot bring the problem back. */
test("no page offers a button before it works", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-other`, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, `${username}-other`]);
  await gateway("addPhoto", groupId, username, "Lake view");
  const callId = await gateway("callAs", groupId, `${username}-other`, "VIDEO");
  await signIn(page, username, "/groups");
  for (const path of ["/settings", "/groups/new", "/profile", "/profile/delete", `/groups/${groupId}`, `/groups/${groupId}/invitations`, `/groups/${groupId}/settings`, `/groups/${groupId}/photos`, `/groups/${groupId}/expenses/new`, `/groups/${groupId}/events/new`, `/groups/${groupId}/location`, `/groups/${groupId}/calls/${callId}`]) {
    const html = await (await page.request.get(path)).text();
    const buttons = html.match(/<button[^>]*>|<input[^>]*role="switch"[^>]*>/g) ?? [];
    expect(buttons.length, path).toBeGreaterThan(0);
    expect(buttons.filter((button) => !/ disabled=""/.test(button)), path).toEqual([]);
  }
});
