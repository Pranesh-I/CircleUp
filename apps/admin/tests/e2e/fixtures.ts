import { randomUUID } from "node:crypto";
import { expect, type Page, test as base } from "@playwright/test";
import type { FakeGateway } from "../fakes/gateway.ts";

/** Call a test control of the fake gateway. */
export async function gateway<K extends keyof FakeGateway>(
  name: K, ...args: FakeGateway[K] extends (...a: infer A) => unknown ? A : never
): Promise<FakeGateway[K] extends (...a: never) => infer R ? R : never> {
  const response = await fetch(`http://127.0.0.1:4111/__test/${name}`, { method: "POST", body: JSON.stringify(args) });
  if (!response.ok) throw new Error(`${name} failed: ${await response.text()}`);
  return ((await response.json()) as { result: never }).result;
}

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

export async function signIn(page: Page, username: string, path = "/start"): Promise<void> {
  await page.goto(path);
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await submitLogin(page, username);
  await isReady(page);
}

/** Wait until the page of a signed-in person reacts to clicks. Before that, a link is an ordinary one that loads a whole page. */
export async function isReady(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
}

export async function platformAdmin(username: string, name = "Priya Shah"): Promise<string> {
  const accountId = await gateway("register", username, name);
  await gateway("setPlatformAdmin", username);
  return accountId;
}

/** An administrator of a new organization. */
export async function organizationAdmin(username: string, organization: string, region = "IN"): Promise<{ accountId: string; organizationId: string }> {
  const accountId = await gateway("register", username, "Omar Haddad");
  const organizationId = await gateway("addOrganization", organization, region);
  await gateway("setRole", organizationId, username, "ADMIN");
  return { accountId, organizationId };
}
