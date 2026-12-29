import { landscape } from "../fakes/png.ts";
import { expect, gateway, signIn, test } from "./fixtures";

test("the owner changes the colour, the name and the description, and members see them", async ({ page, username, browser }) => {
  for (const [who, name] of [[username, "Asha"], [`${username}-ravi`, "Ravi"], [`${username}-late`, "Meera"]] as const) await gateway("register", who, name);
  const groupId = await gateway("createGroup", "Weekend hikers", [username, `${username}-ravi`]);
  await signIn(page, username, `/groups/${groupId}`);
  await page.getByRole("link", { name: "Group settings" }).click();
  const before = await page.getByRole("radio", { checked: true }).inputValue();
  const wanted = before === "lime" ? "Red" : "Lime";
  await page.getByRole("radio", { name: wanted }).check();
  await page.getByLabel("Group name").fill(" ");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("Group name")).toBeFocused();
  await page.getByLabel("Group name").fill("Sunday hikers");
  await page.getByLabel("Description (optional)").fill("Every second Sunday");
  // Somebody joins in between: nothing is lost, and the second try works.
  await gateway("joinGroup", groupId, `${username}-late`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Your entries are still here" })).toBeVisible();
  await expect(page.getByText("3 members")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Your changes are saved.")).toBeVisible();
  await expect(page.locator(`.in-group.colour-${wanted.toLowerCase()}`)).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await signIn(other, `${username}-ravi`, `/groups/${groupId}`);
  await expect(other.getByRole("heading", { name: "Sunday hikers" })).toBeAttached();
  await expect(other.getByText("Every second Sunday")).toBeVisible();
  await expect(other.locator(`.in-group.colour-${wanted.toLowerCase()}`)).toBeVisible();
  await expect(other.getByRole("link", { name: "Group settings" })).toHaveCount(0);
  await other.goto(`/groups/${groupId}/settings`);
  await expect(other.getByText("Only the owner of the group can change them.")).toBeVisible();
  await expect(other.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await other.context().close();
});

test("the owner chooses the photo and the banner on the device, and neither gets into the album", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-ravi`, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, `${username}-ravi`]);
  await signIn(page, username, `/groups/${groupId}/settings`);
  const pictures = page.getByRole("region", { name: "Pictures of the group" });
  const choose = async (button: string, seed: number) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: button }).click()]);
    await chooser.setFiles({ name: "lake.png", mimeType: "image/png", buffer: landscape(seed) });
  };
  await choose("Change photo", 1);
  await expect(page.getByText("The group’s photo is changed.")).toBeVisible();
  await expect(pictures.locator("img")).toHaveCount(1);
  await choose("Change banner", 2);
  await expect(page.getByText("The banner is changed.")).toBeVisible();
  await expect(pictures.locator("img")).toHaveCount(2);
  // The one before is gone, and its space is free again.
  await choose("Change photo", 3);
  await expect(page.getByText("The group’s photo is changed.").last()).toBeVisible();
  await page.getByRole("button", { name: "Remove banner" }).click();
  await expect(page.getByText("The banner is removed.")).toBeVisible();
  await expect(pictures.locator("img")).toHaveCount(1);
  await page.goto(`/groups/${groupId}/photos`);
  await expect(page.getByText("There are no photos yet.")).toBeVisible();
});

test("a photo of the album that was the group's photo before stays in the album", async ({ page, username }) => {
  await gateway("register", username, "Asha");
  await gateway("register", `${username}-ravi`, "Ravi");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, `${username}-ravi`]);
  const photoId = await gateway("addPhoto", groupId, `${username}-ravi`, "Lake view", 0);
  await gateway("setGroupPictures", groupId, photoId);
  await signIn(page, username, `/groups/${groupId}/settings`);
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("The group’s photo is removed.")).toBeVisible();
  await page.goto(`/groups/${groupId}/photos`);
  await expect(page.getByRole("button", { name: "Open: Lake view" })).toBeVisible();
});
