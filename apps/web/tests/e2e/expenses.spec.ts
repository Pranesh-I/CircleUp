import type { Page } from "@playwright/test";
import { expect, gateway, hold, signIn, test } from "./fixtures";

/** Asha (`username`), Ravi and Meera in one group. */
async function trio(username: string) {
  const [ravi, meera] = [`${username}-r`, `${username}-m`];
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  await gateway("register", meera, "Meera");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi, meera]);
  return { ravi, meera, groupId, path: `/groups/${groupId}/expenses` };
}
const card = (page: Page, title: string) => page.getByRole("main").locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const item = (page: Page, title: string, text: string) => card(page, title).getByRole("listitem").filter({ hasText: text });
const add = (page: Page) => page.getByRole("button", { name: "Add expense" });

test("adds an expense split equally, exact to the smallest unit", async ({ page, username }) => {
  const { groupId } = await trio(username);
  await signIn(page, username, `/groups/${groupId}`);
  await page.getByRole("link", { name: "Expenses" }).click();
  await expect(page.getByText("There are no expenses yet.")).toBeVisible();
  await page.getByRole("link", { name: "Add an expense" }).click();
  await add(page).click();
  await expect(page.getByLabel("What was it for?")).toBeFocused();
  await expect(page.getByLabel("Amount in INR")).toHaveAccessibleDescription(/such as 125\.00, without commas/);
  await page.getByLabel("What was it for?").fill("Dinner");
  await page.getByLabel("Amount in INR").fill("1,00");
  await add(page).click();
  await expect(page.getByLabel("Amount in INR")).toBeFocused();
  await page.getByLabel("Amount in INR").fill("100");
  const preview = card(page, "The split").getByText(/^INR /);
  expect((await preview.allInnerTexts()).sort()).toEqual(["INR 33.33", "INR 33.33", "INR 33.34"]);
  await page.getByLabel("Meera").uncheck(); // The others share it at once.
  await expect(preview).toHaveText(["INR 50.00", "INR 50.00"]);
  await page.getByLabel("Meera").check();
  await page.getByLabel("Date").fill("2026-12-20");
  await add(page).dblclick();

  await expect(page.getByRole("heading", { name: "Dinner" })).toBeVisible();
  await expect(page.getByText("INR 100.00, paid by Asha (you) on 20 Dec 2026")).toBeVisible();
  const shares = card(page, "Divided equally").getByRole("listitem");
  await expect(shares).toHaveCount(3);
  expect((await shares.allInnerTexts()).map((t) => /INR ([\d.]+)/.exec(t)![1]).sort()).toEqual(["33.33", "33.33", "33.34"]);
  await page.getByRole("link", { name: "Back to expenses" }).click();
  await expect(item(page, "Expenses", "Dinner")).toHaveCount(1);
  await expect(item(page, "Balances", "You")).toContainText(/Get back INR 66\.6[67]/);
});

test("splits by amount and by percentage, and says what is left", async ({ page, username }) => {
  const { path } = await trio(username);
  await signIn(page, username, `${path}/new`);
  await page.getByLabel("Currency").selectOption("KWD");
  await page.getByLabel("What was it for?").fill("Hotel");
  await page.getByLabel("Amount in KWD").fill("10.005");
  await page.getByLabel("Who paid?").selectOption("Ravi");
  await page.getByRole("radio", { name: "By amount" }).check();
  await page.getByLabel("Asha (you)").fill("4.005");
  await expect(page.getByText("KWD 6.000 left to divide.")).toBeVisible();
  await add(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "KWD 6.000 is not divided yet." })).toBeVisible();
  await page.getByLabel("Meera").fill("6");
  await expect(page.getByText("Everything is divided.")).toBeVisible();
  await add(page).click();
  await expect(card(page, "Divided by amount").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText("KWD 10.005, paid by Ravi")).toBeVisible();

  await page.goto(`${path}/new`);
  await expect(page.getByLabel("Currency")).toBeHidden(); // The first expense decided it.
  await page.getByLabel("What was it for?").fill("Taxi");
  await page.getByLabel("Amount in KWD").fill("1");
  await page.getByRole("radio", { name: "By percentage" }).check();
  await page.getByLabel("Asha (you)").fill("33.33");
  await page.getByLabel("Ravi").fill("66.68");
  await expect(page.getByText("0.01% too much.")).toBeVisible();
  await page.getByLabel("Ravi").fill("66.67");
  await add(page).click();
  await expect(item(page, "Divided by percentage", "Ravi")).toContainText("66.67%");
  await expect(item(page, "Divided by percentage", "Ravi")).toContainText("KWD 0.667");
});

test("a retry after a lost answer adds only one expense", async ({ page, username }) => {
  const { path } = await trio(username);
  await signIn(page, username, `${path}/new`);
  await gateway("failNext", username, "createExpense", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByLabel("What was it for?").fill("Dinner");
  await page.getByLabel("Amount in INR").fill("90");
  await add(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "took too long" })).toBeVisible();
  await expect(page.getByLabel("Amount in INR")).toHaveValue("90");
  await add(page).click();
  await expect(page.getByRole("heading", { name: "Dinner" })).toBeVisible();
  await page.goto(path);
  await expect(item(page, "Expenses", "Dinner")).toHaveCount(1);
});

test("the creator changes and voids an expense, others cannot", async ({ page, username, browser }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  const id = await gateway("addExpense", groupId, username, "Dinner", "9000", [username, ravi, meera]);
  await signIn(page, username, `${path}/${id}`);
  await page.getByRole("link", { name: "Change expense" }).click();
  await expect(page.getByLabel("Amount in INR")).toHaveValue("90.00");
  await page.getByLabel("Amount in INR").fill("60");
  await page.getByRole("checkbox", { name: "Meera" }).uncheck();

  // Another tab was faster.
  const second = await page.context().newPage();
  await second.goto(`${path}/${id}/edit`);
  await second.getByLabel("What was it for?").fill("Dinner by the lake");
  await second.getByRole("button", { name: "Save changes" }).click();
  await expect(second.getByRole("heading", { name: "Dinner by the lake" })).toBeVisible();
  await second.close();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "changed in the meantime" })).toBeVisible();
  await expect(page.getByLabel("Amount in INR")).toHaveValue("60");
  await page.reload();
  await page.getByLabel("Amount in INR").fill("60");
  await page.getByRole("checkbox", { name: "Meera" }).uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(card(page, "Divided equally").getByRole("listitem")).toHaveCount(2);

  const theirs = await browser.newPage();
  await signIn(theirs, ravi, `${path}/${id}`);
  await expect(theirs.getByText("INR 60.00, paid by Asha")).toBeVisible();
  await expect(theirs.getByRole("button", { name: "Void expense" })).toBeHidden();
  await theirs.goto(`${path}/${id}/edit`);
  await expect(theirs).toHaveURL(`${path}/${id}`);
  await theirs.close();

  await page.getByRole("button", { name: "Void expense" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Void" }));
  await expect(page.getByText("It no longer counts.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Change expense" })).toBeHidden();
  await page.goto(path);
  await expect(page.getByText("You owe nothing here")).toBeVisible();
});

test("an expense with a former member can be voided, not changed", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  const id = await gateway("addExpense", groupId, username, "Dinner", "9000", [username, ravi, meera]);
  await gateway("removeFromGroup", groupId, meera);
  await signIn(page, username, `${path}/${id}/edit`);
  await expect(page).toHaveURL(`${path}/${id}`);
  await expect(page.getByText("so it cannot be changed. You can void it")).toBeVisible();
  await expect(item(page, "Divided equally", "Meera")).toBeVisible();
  await page.getByRole("button", { name: "Void expense" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Void" }));
  await expect(page.getByText("It no longer counts.")).toBeVisible();
});

test("two people settle a debt: record, reject, record again, confirm", async ({ page, username, browser }) => {
  const { ravi, groupId, path } = await trio(username);
  await gateway("addExpense", groupId, ravi, "Dinner", "9000", [username, ravi]);
  await signIn(page, username, path);
  const mine = item(page, "Your debts in this group", "Ravi");
  await expect(mine).toContainText("You owe Ravi INR 45.00");
  await page.getByRole("button", { name: "Record a payment with Ravi" }).click();
  const amount = page.getByLabel("Amount in INR");
  await expect(amount).toHaveValue("45.00");
  await amount.fill("45.01");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(amount).toHaveAccessibleDescription(/At most INR 45\.00/);
  await amount.fill("20");
  await page.getByRole("button", { name: "Record payment" }).dblclick();
  await expect(mine).toContainText("Waiting for Ravi to confirm.");
  await expect(mine).toContainText("You owe Ravi INR 45.00"); // Until it is confirmed.
  await expect(page.getByRole("button", { name: /^Withdraw/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Confirm/ })).toHaveCount(0);

  const theirs = await browser.newPage();
  await signIn(theirs, ravi, "/debts");
  const claim = item(theirs, "Weekend hikers", "Asha");
  await expect(claim).toContainText("Asha paid you INR 20.00. Is that right?");
  await theirs.getByRole("button", { name: /^Reject/ }).click();
  await theirs.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
  await expect(theirs.getByText("The payment was rejected.")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Record a payment with Ravi" }).click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(mine).toContainText("You paid Ravi INR 45.00. Waiting");
  await expect(page.getByRole("button", { name: "Record a payment with Ravi" })).toBeHidden();
  await theirs.reload();
  await theirs.getByRole("button", { name: /^Confirm/ }).click();
  await theirs.getByRole("dialog").getByRole("button", { name: "Confirm" }).dblclick();
  await expect(theirs.getByText("nobody owes you anything")).toBeVisible();
  await theirs.close();

  await page.getByRole("link", { name: "All payments" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "You paid Ravi INR 45.00" })).toContainText("Confirmed");
  await expect(page.getByRole("listitem").filter({ hasText: "You paid Ravi INR 20.00" })).toContainText("Rejected");
});

test("a retry after a lost answer records only one payment, which can be withdrawn", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  await gateway("addExpense", groupId, username, "Dinner", "9000", [username, ravi]);
  await signIn(page, username, path);
  await gateway("failNext", username, "proposeSettlement", { status: 504, reason: "DEADLINE_EXCEEDED", afterCommit: true });
  await page.getByRole("button", { name: "Record a payment with Ravi" }).click();
  await page.getByLabel("Amount in INR").fill("10");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "took too long" })).toBeVisible();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Ravi has to confirm this payment.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Withdraw/ })).toHaveCount(1);
  await page.getByRole("button", { name: /^Withdraw/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByText("The payment was withdrawn.")).toBeVisible();
});

test("explains a payment that is larger than the debt has become", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const id = await gateway("addExpense", groupId, ravi, "Dinner", "9000", [username, ravi]);
  await signIn(page, username, path);
  await page.getByRole("button", { name: "Record a payment with Ravi" }).click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Waiting for Ravi")).toBeVisible();
  await page.context().clearCookies();
  await signIn(page, ravi, `${path}/${id}`);
  await page.getByRole("button", { name: "Void expense" }).click();
  await hold(page.getByRole("dialog").getByRole("button", { name: "Void" }));
  await expect(page.getByText("It no longer counts.")).toBeVisible();
  await page.goto(path);
  await expect(page.getByText("You and Asha owe each other nothing.")).toBeVisible();
  await page.getByRole("button", { name: /^Confirm/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The debt is now smaller than this payment." })).toBeVisible();
});

test("suggests fewer payments, but offers only direct debts", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  // Asha owes Ravi 50, Ravi owes Meera 50. The suggestion is that Asha pays Meera.
  await gateway("addExpense", groupId, ravi, "Dinner", "5000", [username]);
  await gateway("addExpense", groupId, meera, "Hotel", "5000", [ravi]);
  await signIn(page, username, path);
  await expect(card(page, "Fewer payments").getByRole("listitem")).toHaveText(["You → Meera: INR 50.00"]);
  await expect(card(page, "Fewer payments").getByRole("button")).toHaveCount(0);
  await expect(card(page, "Your debts in this group").getByRole("listitem")).toHaveCount(1);
  await expect(item(page, "Your debts in this group", "Ravi")).toContainText("You owe Ravi INR 50.00");
  await expect(item(page, "Balances", "Ravi")).toContainText("Even");
});

test("a former member still sees and settles their own debt, and nothing else", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  await gateway("addExpense", groupId, ravi, "Dinner", "9000", [username, ravi, meera]);
  await gateway("removeFromGroup", groupId, username);
  await signIn(page, username, path);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByRole("link", { name: "See your debts" }).click();
  const debt = item(page, "A group you are no longer in", "Ravi");
  await expect(debt).toContainText("You owe Ravi INR 30.00");
  await expect(page.getByText(/Meera|Weekend hikers/)).toHaveCount(0);
  await page.getByRole("button", { name: "Record a payment with Ravi" }).click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(debt).toContainText("Waiting for Ravi to confirm.");
});

test("explains a suspended group and a feature that is off, and keeps debts reachable", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const id = await gateway("addExpense", groupId, ravi, "Dinner", "9000", [username, ravi]);
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_SUSPENDED");
  await signIn(page, username, `${path}/${id}`); // The list explains it.
  await expect(page).toHaveURL(path);
  await expect(page.getByText("cannot be opened in its current state")).toBeVisible();
  await expect(item(page, "Your debts in this group", "Ravi")).toContainText("You owe Ravi INR 45.00");
  await expect(page.getByRole("link", { name: "Add an expense" })).toBeHidden();
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_ACTIVE");
  await gateway("failNext", username, "getBalances", { status: 422, reason: "FEATURE_DISABLED" });
  await page.reload();
  await expect(page.getByText("Expenses are switched off for this group.")).toBeVisible();
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_RESTRICTED");
  await page.goto(`${path}/new`);
  await expect(page.getByText("Expenses can be added while the group is active.")).toBeVisible();
});

test("fits a phone", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  await gateway("addExpense", groupId, ravi, "A very long description without any purpose other than being long", "123456789012", [username, ravi, meera]);
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, username, path);
  for (const target of [path, `${path}/new`, "/debts", `${path}/payments`]) {
    await page.goto(target);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), target).toBeLessThanOrEqual(360);
  }
});

test("reminds somebody once a day, and only who owes", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  await gateway("addExpense", groupId, username, "Dinner", "9000", [username, ravi]);
  await gateway("addExpense", groupId, meera, "Taxi", "2000", [username, meera]);
  await signIn(page, username, path);
  const remind = page.getByRole("button", { name: /^Remind / });
  await expect(remind).toHaveCount(1); // Not Meera, to whom Asha owes money.
  await remind.click();
  await expect(page.getByText("A friendly reminder is on its way to Ravi.")).toBeVisible();
  await expect(page.getByText(/^Reminded\. You can again from /)).toBeVisible();
  await expect(remind).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/^Reminded\. You can again from /)).toBeVisible();
  await expect(remind).toHaveCount(0);
});

test("says so when somebody was reminded from another device", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  await gateway("addExpense", groupId, username, "Dinner", "9000", [username, ravi]);
  await signIn(page, username, path);
  await gateway("failNext", username, "remindDebtor", { status: 422, reason: "REMINDED_ALREADY" });
  await page.getByRole("button", { name: "Remind Ravi" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You have reminded them already." })).toBeVisible();
});
