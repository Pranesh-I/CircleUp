import type { Page } from "@playwright/test";
import { expect, gateway, isReady, organizationAdmin, platformAdmin, signIn, test } from "./fixtures";

const dialog = (page: Page) => page.getByRole("dialog");
const feature = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: new RegExp(`^${name}`) });
const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) });

test("switches calls off for everybody with one reason, and on again", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username, "/rules");
  await expect(page.getByRole("heading", { name: "Rules for everybody" })).toBeVisible();
  await expect(page.getByText("Version 1, published by CircleUp itself")).toBeVisible();
  await expect(feature(page, "Calls")).toContainText("On");

  await page.getByRole("button", { name: "Switch calls off" }).click();
  await expect(dialog(page)).toContainText("Running calls end within 5 seconds");
  await page.getByRole("button", { name: "Switch off now" }).click();
  await expect(page.getByText("Say why, in a few words.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Reason" })).toBeFocused();
  expect((await world("rulesOf", "GLOBAL"))!.revision).toBe("1");
  await page.getByRole("textbox", { name: "Reason" }).fill("Calls disturb the exam week");
  await page.getByRole("textbox", { name: "Reason" }).press("Enter");

  await expect(page.getByRole("status").filter({ hasText: "Published. Version 2" })).toBeFocused();
  await expect(feature(page, "Calls")).toContainText("Off");
  await expect(page.getByText("published by Priya Shah (you)")).toBeVisible();
  const { rules, reason } = (await world("rulesOf", "GLOBAL"))!;
  expect(reason).toBe("Calls disturb the exam week");
  expect(rules).toMatchObject({ callsEnabled: false, locationEnabled: true, groupMaximumSize: 20, maximumImageBytes: "10000000", acceptedImageTypes: ["IMAGE_TYPE_JPEG", "IMAGE_TYPE_PNG", "IMAGE_TYPE_WEBP"] });

  await page.getByRole("button", { name: "Switch calls on" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("The exams are over");
  await page.getByRole("button", { name: "Switch on now" }).click();
  await expect(page.getByText("Published. Version 3")).toBeVisible();
  await expect(feature(page, "Calls")).toContainText("On");
});

test("a switch that somebody else overtook changes nothing and says so", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await platformAdmin(world, `${username}-other`, "Lena Vogt");
  await signIn(page, username, "/rules");
  await page.getByRole("button", { name: "Switch calls off" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("Maintenance");
  await world("publishRules", `${username}-other`, "GLOBAL", "", { eventsEnabled: false });
  await page.getByRole("button", { name: "Switch off now" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "your change was not made. Lena Vogt published version 2" })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await expect(feature(page, "Events")).toContainText("Off");
  await expect(feature(page, "Calls")).toContainText("On");
  // The reason is still there, and now it works.
  await page.getByRole("button", { name: "Switch calls off" }).click();
  await expect(page.getByRole("textbox", { name: "Reason" })).toHaveValue("Maintenance");
  await page.getByRole("button", { name: "Switch off now" }).click();
  await expect(page.getByText("Published. Version 3")).toBeVisible();
  expect((await world("rulesOf", "GLOBAL"))!.rules).toMatchObject({ callsEnabled: false, eventsEnabled: false });
});

test("the editor marks changes, shows the old values and asks before publishing", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username, "/rules");
  await page.getByRole("link", { name: "Change rules" }).click();
  await expect(page.getByRole("heading", { name: "Change the rules for everybody" })).toBeVisible();
  await page.getByRole("button", { name: "Check and publish" }).click();
  await expect(page.getByText("Nothing is different from version 1")).toBeVisible();

  await page.getByLabel("Youngest age to be in a group").fill("17");
  await page.getByRole("button", { name: "Check and publish" }).click();
  await expect(page.getByLabel("Youngest age to be in a group")).toBeFocused();
  await expect(page.getByText("Enter 18 or more.")).toBeVisible();
  await expect(dialog(page)).toBeHidden();

  await page.getByLabel("Youngest age to be in a group").fill("21");
  await expect(page.getByText("Was: 18 years")).toBeVisible();
  await page.getByLabel("Most members of a group").fill("10");
  await page.getByRole("switch", { name: "Photos" }).click();
  await expect(page.getByText("Was: On")).toBeVisible();
  await expect(page.getByText("Changed", { exact: true })).toHaveCount(3);
  await page.getByRole("button", { name: "Check and publish" }).click();
  await expect(dialog(page)).toContainText("Most members of a group: from 20 members to 10 members");
  await expect(dialog(page)).toContainText("Photos: from On to Off");
  await expect(dialog(page)).toContainText("Nobody is removed.");
  await page.getByRole("textbox", { name: "Reason" }).fill("Smaller groups");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page).toHaveURL("/rules?published=2");
  await expect(row(page, "Most members")).toContainText("10 members");
  await expect(row(page, "Youngest age to be in a group")).toContainText("21 years");
  await expect(row(page, "Oldest age to register")).toContainText("No limit");
});

test("if somebody else published in between, the editor says what changed and keeps the entries", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await platformAdmin(world, `${username}-other`, "Lena Vogt");
  await signIn(page, username, "/rules/edit");
  await page.getByLabel("Most members of a group").fill("10");
  await world("publishRules", `${username}-other`, "GLOBAL", "", { groupMaximumSize: 15, callsEnabled: false }, "Exam week");
  await page.getByRole("button", { name: "Check and publish" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("Smaller groups");
  await page.getByRole("button", { name: "Publish now" }).click();

  const notice = page.getByRole("alert").filter({ hasText: "Lena Vogt published version 2 in between" });
  await expect(notice).toContainText("Exam week");
  await expect(notice).toContainText("Calls: from On to Off");
  await expect(notice).toContainText("Most members of a group: from 20 members to 15 members");
  await expect(notice).toContainText("Your entries are still here");
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByLabel("Most members of a group")).toHaveValue("10");
  await expect(page.getByText("Was: 15 members")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Calls" })).not.toBeChecked();
  expect((await world("rulesOf", "GLOBAL"))!.revision).toBe("2");

  await page.getByRole("button", { name: "Check and publish" }).click();
  await expect(dialog(page)).not.toContainText("Calls");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByText("Published. Version 3")).toBeVisible();
  expect((await world("rulesOf", "GLOBAL"))!.rules).toMatchObject({ groupMaximumSize: 10, callsEnabled: false });
});

test("an unclear outcome keeps the entries, and a repeat finds the own version", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username, "/rules/edit");
  await page.getByLabel("Most members of a group").fill("10");
  await gateway("failNext", username, "createRuleRevision", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByRole("button", { name: "Check and publish" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("Smaller groups");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("That took too long. Try again.");
  await page.getByRole("button", { name: "Publish now" }).click();
  // Group does not know that it is a repeat. The page says who published: this person.
  await expect(page.getByRole("alert").filter({ hasText: "Priya Shah (you) published version 2 in between" })).toContainText("You have no other changes than these.");
  expect((await world("rulesOf", "GLOBAL"))!.revision).toBe("2");
});

test("a region can only be stricter, and shows the wider limit", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  const club = await world("addOrganization", "Riverside Club", "IN");
  await world("addOrganization", "Hill School", "DE");
  await signIn(page, username, "/rules");
  await page.getByLabel("Show the rules for").selectOption("India (IN)");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Rules for India (IN)" })).toBeVisible();
  await expect(page.getByText("Nothing is set here.")).toBeVisible();
  await expect(row(page, "Most members")).toContainText("Not set here");

  await page.getByRole("link", { name: "Change rules" }).click();
  await page.getByLabel("Fewest members of a group").fill("30");
  await expect(page.getByText("the lowest value would be 30 and the highest 20")).toBeVisible();
  await page.getByLabel("Fewest members of a group").fill("");
  await page.getByLabel("Most members of a group").fill("12");
  await page.getByRole("switch", { name: "Calls" }).click();
  await page.getByRole("button", { name: "Check and publish" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("Local law");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(row(page, "Most members")).toContainText(/12 members.*12 members.*20 members/);
  expect(await world("rulesOf", "REGION", "IN")).toMatchObject({ revision: "2", rules: { groupMaximumSize: 12, callsEnabled: false } });
  expect((await world("rulesOf", "REGION", "IN"))!.rules).not.toHaveProperty("locationEnabled");

  // An organization is not offered. Its page leads to its rules, and it has none of its own.
  await expect(page.getByLabel("Show the rules for").getByRole("option")).toHaveText(["Everybody", /^Germany/, "India (IN)"]);
  await page.goto(`/rules?organization=${club}`);
  await expect(page.getByRole("heading", { name: "Rules for Riverside Club" })).toBeVisible();
  await expect(row(page, "Most members")).toContainText("12 members");
  await expect(feature(page, "Calls")).toContainText("Switched off in the wider rules");
  await expect(page.getByText("You can look at these rules. Only administrators of Riverside Club can change them.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Change rules" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Switch/ })).toHaveCount(0);
});

test("an organization's administrator changes its rules and sees no others", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  const other = await world("addOrganization", "Hill School");
  await platformAdmin(world, `${username}-platform`);
  await signIn(page, username, "/rules");
  await expect(page.getByRole("heading", { name: "Rules for Riverside Club" })).toBeVisible();
  await expect(page.getByLabel("Show the rules for")).toHaveCount(0);
  await page.getByRole("button", { name: "Switch calls off" }).click();
  await expect(dialog(page)).toContainText("Switch calls off for Riverside Club?");
  await page.getByRole("textbox", { name: "Reason" }).fill("Quiet week");
  await page.getByRole("button", { name: "Switch off now" }).click();
  await expect(page.getByText("Published. Version 2")).toBeVisible();
  expect((await world("rulesOf", "ORGANIZATION", organizationId))!.rules).toEqual({ callsEnabled: false });

  // Switched off for everybody too: switching it on here would do nothing.
  await world("publishRules", `${username}-platform`, "GLOBAL", "", { eventsEnabled: false });
  await page.reload();
  await expect(feature(page, "Events")).toContainText("Switched off in the wider rules");
  await expect(page.getByRole("button", { name: "Switch events on" })).toHaveCount(0);

  for (const path of ["/rules?region=IN", `/rules?organization=${other}`, "/rules/edit?region=IN", `/rules/edit?organization=${other}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "You may not do this" }), path).toBeVisible();
  }
});

test("a contradiction that only Group can see is explained, and nothing is lost", async ({ page, username, world }) => {
  const { organizationId } = await organizationAdmin(world, username, "Riverside Club");
  await signIn(page, username, "/rules/edit");
  await page.getByLabel("Fewest members of a group").fill("30");
  await page.getByRole("button", { name: "Check and publish" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("Larger groups");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("These rules do not fit together.");
  await page.getByRole("button", { name: "Go on editing" }).click();
  await expect(page.getByLabel("Fewest members of a group")).toHaveValue("30");
  expect(await world("rulesOf", "ORGANIZATION", organizationId)).toBeNull();
});

test("losing the role while the page is open is refused by the server, and the question goes away", async ({ page, username, world }) => {
  await organizationAdmin(world, username, "Hill School");
  await world("setPlatformAdmin", username);
  await signIn(page, username, "/rules");
  await page.getByRole("button", { name: "Switch calls off" }).click();
  await page.getByRole("textbox", { name: "Reason" }).fill("Maintenance");
  await world("setPlatformAdmin", username, false);
  await page.getByRole("button", { name: "Switch off now" }).click();
  // The page now shows what is left to them. The question about everybody must not stay open there.
  await expect(page.getByRole("heading", { name: "Rules for Hill School" })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  expect((await world("rulesOf", "GLOBAL"))!.revision).toBe("1");
});

test("no button works before the page does, and nothing is lost on a slow start", async ({ page, username, world }) => {
  await platformAdmin(world, username);
  await signIn(page, username, "/rules");
  for (const path of ["/start", "/rules", "/rules/edit"]) {
    const html = await (await page.request.get(path)).text();
    const buttons = html.match(/<button[^>]*>|<input[^>]*role="switch"[^>]*>/g) ?? [];
    expect(buttons.length, path).toBeGreaterThan(0);
    expect(buttons.filter((button) => !/ disabled=""/.test(button)), path).toEqual([]);
  }
  await page.goto("/rules/edit");
  await isReady(page);
});
