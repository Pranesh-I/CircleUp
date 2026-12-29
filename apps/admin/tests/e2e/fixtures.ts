import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test as base } from "@playwright/test";
import type { FakeGateway } from "../fakes/gateway.ts";
import type { World } from "../fakes/world.ts";

type Controls<T> = <K extends keyof T>(name: K, ...args: T[K] extends (...a: infer A) => unknown ? A : never) => Promise<T[K] extends (...a: never) => infer R ? R : never>;

async function control(path: string, args: unknown[]): Promise<never> {
  const response = await fetch(`http://127.0.0.1:4111/__test/${path}`, { method: "POST", body: JSON.stringify(args) });
  if (!response.ok) throw new Error(`${path} failed: ${await response.text()}`);
  return ((await response.json()) as { result: never }).result;
}
/** Call a test control of the fake gateway. */
export const gateway: Controls<FakeGateway> = (name, ...args) => control(name, args);

interface Fixtures {
  /** Somebody in a world that no other test uses. Others in it: `${username}-name`. */
  username: string;
  /** Call a test control of this test's world. */
  world: Controls<World>;
}

export const test = base.extend<Fixtures>({
  username: async ({}, provide) => { await provide(`w${randomUUID().slice(0, 8)}.user`); },
  world: async ({ username }, provide) => { await provide((name, ...args) => control(`${name}/${username}`, args)); },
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

export async function platformAdmin(world: Controls<World>, username: string, name = "Priya Shah"): Promise<string> {
  const accountId = await world("register", username, name);
  await world("setPlatformAdmin", username);
  return accountId;
}

/** An administrator of a new organization. */
export async function organizationAdmin(world: Controls<World>, username: string, organization: string, region = "IN"): Promise<{ accountId: string; organizationId: string }> {
  const accountId = await world("register", username, "Omar Haddad");
  const organizationId = await world("addOrganization", organization, region);
  await world("setRole", organizationId, username, "ADMIN");
  return { accountId, organizationId };
}

/** An action from the menu of a row. */
export async function choose(page: Page, name: string, action: string): Promise<void> {
  await page.getByRole("button", { name: `Options for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

/** What cannot be undone must be held. A little longer than HOLD_MS in hold-button.tsx. */
export const hold = (button: Locator) => button.click({ delay: 1_100 });
