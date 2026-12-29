import { landscape } from "../fakes/png.ts";
import { expect, gateway, signIn, test } from "./fixtures";

async function album(username: string) {
  const other = `${username}-other`;
  await gateway("register", username, "Asha");
  await gateway("register", other, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, other]);
  return { other, groupId, path: `/groups/${groupId}/photos` };
}

test("a folder is created, filled, renamed and deleted, and its photos stay", async ({ page, username }) => {
  const { other, groupId, path } = await album(username);
  await gateway("addPhoto", groupId, other, "Lake view", 1);
  await gateway("addPhoto", groupId, username, "Old bridge", 2);
  await signIn(page, username, path);
  await page.getByRole("button", { name: "New folder" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog.getByLabel("Name")).toHaveAccessibleDescription("Enter a name.");
  await dialog.getByLabel("Name").fill("Goa trip");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("There are no photos in this folder yet.")).toBeVisible();

  // Straight into the open folder.
  await page.getByLabel("Photos", { exact: true }).setInputFiles({ name: "beach.png", mimeType: "image/png", buffer: landscape(3) });
  await page.getByLabel("Caption for beach.png, optional").fill("Beach");
  await page.getByRole("button", { name: "Add photos" }).click();
  await expect(page.getByRole("button", { name: "Open: Beach" })).toBeVisible();

  const folders = page.getByRole("navigation", { name: "Folders" });
  await folders.getByRole("link", { name: "All photos" }).click();
  await expect(page.getByRole("button", { name: /^Open: / })).toHaveCount(3);
  await page.getByRole("button", { name: "Move photos" }).click();
  await page.getByRole("checkbox", { name: "Choose: Old bridge" }).check();
  await page.getByRole("checkbox", { name: "Choose: Lake view" }).check();
  await expect(page.getByText("2 photos chosen.")).toBeVisible();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await folders.getByRole("link", { name: "Goa trip" }).click();
  await expect(page.getByRole("button", { name: /^Open: / })).toHaveCount(3);
  await expect(folders.getByRole("link", { name: "Goa trip" })).toHaveText("Goa trip3");

  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Goa 2026");
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  await expect(folders.getByRole("link", { name: "Goa 2026" })).toBeVisible();
  await page.getByRole("button", { name: "Delete folder" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete folder" }).click();
  await expect(page).toHaveURL(path);
  await expect(folders).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Open: / })).toHaveCount(3);
});

test("a member moves only their own photos, and a deleted folder leads to the album", async ({ page, username }) => {
  const { other, groupId, path } = await album(username);
  await gateway("addPhoto", groupId, username, "Lake view", 1);
  await gateway("addPhoto", groupId, other, "Old bridge", 2);
  const folderId = await gateway("addFolder", groupId, username, "Goa trip");
  await signIn(page, other, `${path}?folder=${folderId}`);
  await expect(page.getByRole("button", { name: "New folder" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rename" })).toHaveCount(0);
  await page.getByRole("link", { name: "All photos" }).click();
  await page.getByRole("button", { name: "Move photos" }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await page.getByRole("checkbox", { name: "Choose: Old bridge" }).check();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect.poll(() => gateway("captionsIn", groupId, folderId)).toEqual(["Old bridge"]);
  await gateway("deleteFolderIn", groupId, folderId);
  await page.goto(`${path}?folder=${folderId}`);
  await expect(page).toHaveURL(path);
  await expect(page.getByRole("button", { name: /^Open: / })).toHaveCount(2);
});
