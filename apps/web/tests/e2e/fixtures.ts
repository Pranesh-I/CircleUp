import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test as base } from "@playwright/test";
import type { FakeGateway } from "../fakes/gateway.ts";

const controls = (port: number) => async <K extends keyof FakeGateway>(
  name: K, ...args: FakeGateway[K] extends (...a: infer A) => unknown ? A : never
): Promise<FakeGateway[K] extends (...a: never) => infer R ? R : never> => {
  const response = await fetch(`http://127.0.0.1:${port}/__test/${name}`, { method: "POST", body: JSON.stringify(args) });
  if (!response.ok) throw new Error(`${name} failed: ${await response.text()}`);
  return ((await response.json()) as { result: never }).result;
};
/** Call a test control of the fake gateway. */
export const gateway = controls(4101);
/** The second app of playwright.config.ts has no LiveKit. */
export const APP_WITHOUT_CALLS = "http://localhost:3101";
export const gatewayWithoutCalls = controls(4102);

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
  await isReady(page);
}

/** Wait until the page of a signed-in person reacts to clicks. Before that, a link is an ordinary one that loads a whole page. */
export async function isReady(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeEnabled();
}

/** One of the actions behind the three dots of a member. */
export async function choose(page: Page, name: string, action: string): Promise<void> {
  await page.getByRole("button", { name: `Options for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

/** What cannot be undone must be held. A little longer than HOLD_MS in hold-button.tsx. */
export const hold = (button: Locator) => button.click({ delay: 1_100 });
