import type { Page } from "@playwright/test";
import { toWallTime } from "../../src/lib/event-time.ts";
import { expect, gateway, signIn, test } from "./fixtures";

test.use({ timezoneId: "Asia/Kolkata" });

async function trio(username: string) {
  const [ravi, meera] = [`${username}-r`, `${username}-m`];
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  await gateway("register", meera, "Meera");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi, meera]);
  return { ravi, meera, groupId, path: `/groups/${groupId}/events/polls` };
}
const poll = (page: Page, question: string) => page.getByRole("region", { name: question });
const option = (page: Page, text: string) => page.getByRole("button", { name: new RegExp(`^${text}`) });

test("the group is asked from the chat, votes, and the winner becomes an event", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  await signIn(page, username, `/groups/${groupId}/chat`);
  await page.getByRole("button", { name: "Add something else" }).click();
  await page.getByRole("menuitem", { name: "Poll" }).click();
  await page.getByRole("button", { name: "Ask the group" }).click();
  await expect(page.getByLabel("Question")).toBeFocused();
  await page.getByLabel("Question").fill("Where do we go?");
  await page.getByLabel("Option 1").fill("Goa");
  await page.getByRole("button", { name: "Ask the group" }).click();
  await expect(page.getByLabel("Option 1")).toHaveAccessibleDescription("Enter at least two options.");
  await page.getByLabel("Option 2").fill("Ooty");
  await page.getByRole("button", { name: "Add an option" }).click();
  await page.getByLabel("Option 3").fill("Munnar");
  await page.getByRole("button", { name: "Ask the group" }).click();

  await expect(page).toHaveURL(path);
  const asked = poll(page, "Where do we go?");
  await expect(asked).toContainText("Asked by you");
  await option(page, "Ooty").click();
  await expect(option(page, "Ooty")).toHaveAttribute("aria-pressed", "true");
  await option(page, "Goa").click();
  await expect(option(page, "Goa")).toHaveText("Goa1 vote");
  await expect(option(page, "Ooty")).toHaveText("Ooty0 votes");
  await option(page, "Goa").click();
  await expect(option(page, "Goa")).toHaveText("Goa0 votes");
  await option(page, "Goa").click();
  await expect(option(page, "Goa")).toHaveAttribute("aria-pressed", "true");

  const [{ pollId }] = (await gateway("pollsIn", groupId)) as [{ pollId: string }];
  await gateway("voteAs", groupId, ravi, pollId, "Goa");
  await gateway("voteAs", groupId, meera, pollId, "Ooty");
  await page.getByRole("button", { name: "Close the poll: Where do we go?" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close the poll" }).click();
  await expect(asked).toContainText("“Goa” won.");
  await expect(option(page, "Ooty")).toBeDisabled();
  await page.getByRole("link", { name: "Plan “Goa” as an event" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Goa");
  await expect(page.getByLabel("Description (optional)")).toHaveValue("Where do we go?");
  await page.getByLabel("Start", { exact: true }).fill(toWallTime(Date.now() + 2 * 86_400_000, "Asia/Kolkata"));
  await page.getByRole("button", { name: "Plan event" }).click();
  await expect(page.getByRole("heading", { name: "Goa", level: 1 })).toBeVisible();
  const event = page.url();
  await page.goto(path);
  await expect(page.getByRole("link", { name: /^Plan “/ })).toHaveCount(0);
  await page.getByRole("link", { name: "See the event" }).click();
  await expect(page).toHaveURL(event);
});

test("a member votes, but cannot close, and hears when it was closed meanwhile", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  const pollId = await gateway("askAs", groupId, ravi, "When?", ["Saturday", "Sunday"]);
  await signIn(page, meera, path);
  await expect(poll(page, "When?")).toContainText("Asked by Ravi");
  await expect(page.getByRole("button", { name: /^Close the poll/ })).toHaveCount(0);
  await gateway("closePollAs", groupId, ravi, pollId);
  await option(page, "Sunday").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("closed in the meantime");
  await page.getByRole("button", { name: "Show the current votes" }).click();
  await expect(poll(page, "When?")).toContainText("Nobody voted.");
});
