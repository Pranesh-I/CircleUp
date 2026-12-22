import { randomUUID } from "node:crypto";
import { expect, type Page, test as base } from "@playwright/test";

interface Fixtures {
  /** A username no other test uses. */
  username: string;
}

export const test = base.extend<Fixtures>({
  username: async ({}, provide) => { await provide(`user-${randomUUID().slice(0, 8)}`); },
  page: async ({ page }, provide) => {
    // Fail on anything the Content-Security-Policy blocks and on uncaught errors.
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(String(error)));
    page.on("console", (message) => { if (/Content Security Policy/i.test(message.text())) problems.push(message.text()); });
    await provide(page);
    expect(problems).toEqual([]);
  },
});
export { expect };

/** Complete the provider's form after something led there. */
export async function submitLogin(page: Page, username: string): Promise<void> {
  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signIn(page: Page, username: string, path = "/groups"): Promise<void> {
  await page.goto(path);
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await submitLogin(page, username);
}
