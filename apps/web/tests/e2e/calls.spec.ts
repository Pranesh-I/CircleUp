import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, gateway, isReady, signIn, test } from "./fixtures";

// Chromium's own invented microphone and camera.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }, permissions: ["microphone", "camera"] });

/** Asha (`username`) owns the group. Ravi and Meera are members. */
async function trio(username: string) {
  const [ravi, meera] = [`${username}-r`, `${username}-m`];
  await gateway("register", username, "Asha");
  await gateway("register", ravi, "Ravi");
  await gateway("register", meera, "Meera");
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ravi, meera]);
  return { ravi, meera, groupId, group: `/groups/${groupId}`, path: `/groups/${groupId}/calls` };
}
async function another(browser: Browser, username: string, path: string): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({ baseURL: "http://localhost:3100", permissions: ["microphone", "camera"] });
  const page = await context.newPage();
  await signIn(page, username, path);
  return { page, context };
}
const join = (page: Page) => page.getByRole("button", { name: "Join call" });
const leave = (page: Page) => page.getByRole("button", { name: "Leave call" });
const inside = (page: Page) => page.getByRole("heading", { name: "You are in the call" });
const person = (page: Page, name: string) => page.getByRole("list", { name: "In the call" }).getByRole("listitem").filter({ hasText: name });
const microphone = (page: Page) => page.getByRole("switch", { name: "Microphone" });
const camera = (page: Page) => page.getByRole("switch", { name: "Camera" });

/** Pictures that really move, by the name below them. */
const moves = (page: Page, name: string) => expect.poll(() => person(page, name).locator("video").evaluate((video: HTMLVideoElement) => video.videoWidth > 0 && video.currentTime > 0).catch(() => false), { message: `the picture of ${name}` }).toBe(true);

/** Of the sound that the page plays now, during one second: 0 is silence. */
const loudness = (page: Page) => page.locator("audio").evaluate(async (audio: HTMLAudioElement) => {
  const context = new AudioContext();
  await context.resume();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(audio.srcObject as MediaStream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let loudest = 0;
  for (const ends = Date.now() + 1_200; Date.now() < ends; await new Promise((resolve) => setTimeout(resolve, 20))) {
    analyser.getFloatTimeDomainData(samples);
    loudest = Math.max(loudest, ...samples.map(Math.abs));
  }
  await context.close();
  return loudest;
});

/** Everything the page says to the outside, to look for a token in. A LiveKit token starts like every JWT. */
function listen(page: Page) {
  const seen: { console: string[]; addresses: string[]; sockets: string[]; bodies: string[] } = { console: [], addresses: [], sockets: [], bodies: [] };
  page.on("console", (message) => seen.console.push(message.text()));
  page.on("pageerror", (error) => seen.console.push(String(error)));
  page.on("websocket", (socket) => seen.sockets.push(socket.url()));
  page.on("framenavigated", (frame) => seen.addresses.push(frame.url()));
  page.on("request", (request) => { seen.addresses.push(request.url(), JSON.stringify(request.headers())); seen.bodies.push(request.postData() ?? ""); });
  return seen;
}
const keptIn = (page: Page) => page.evaluate(async () => JSON.stringify([
  { ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state, (await indexedDB.databases()).map((d) => d.name), await caches.keys(), document.documentElement.outerHTML,
]));

test("two people start, join, see and hear each other, and leave; the token is only in LiveKit's address", async ({ page, username, browser }) => {
  const { ravi, groupId, group, path } = await trio(username);
  const seen = listen(page);
  await signIn(page, username, group);
  await page.getByRole("link", { name: "Calls" }).first().click();
  await expect(page.getByText("There were no calls yet.")).toBeVisible();
  await page.getByRole("button", { name: "Start a video call" }).dblclick();
  await expect(join(page)).toBeEnabled();
  await camera(page).check();
  await join(page).dblclick();
  await expect(inside(page)).toBeFocused();
  await expect(page.getByText("It rings for Meera and Ravi.").or(page.getByText("It rings for Ravi and Meera."))).toBeVisible();
  await expect(microphone(page)).toBeChecked();
  await expect(camera(page)).toBeChecked();
  await moves(page, "Asha (you)");
  const callId = page.url().split("/").pop()!;
  await expect.poll(() => gateway("inCall", groupId, callId, username)).toMatchObject({ status: "PARTICIPANT_STATUS_JOINED", audioMuted: false, videoMuted: false });

  // On the group's page, Ravi sees that somebody calls.
  const other = await another(browser, ravi, group);
  await expect(other.page.getByRole("region", { name: "Call" })).toContainText("In the call: Asha");
  await other.page.getByRole("region", { name: "Call" }).getByRole("link", { name: "Open call" }).click();
  await expect(other.page.getByText("In the call: Asha")).toBeVisible();
  await expect(camera(other.page)).not.toBeChecked(); // Nobody is seen without having asked for it.
  await join(other.page).click();
  await expect(person(page, "Ravi")).toContainText("Microphone on");
  await moves(other.page, "Asha");
  await camera(other.page).check();
  await moves(page, "Ravi");
  // Sound arrives: the invented microphone beeps.
  await expect.poll(() => loudness(page), { message: "sound" }).toBeGreaterThan(0.01);

  // Off means off, for the others and in the API.
  await microphone(other.page).uncheck();
  await camera(other.page).uncheck();
  await expect(person(page, "Ravi")).toContainText("Microphone off");
  await expect(person(page, "Ravi").locator("video")).toHaveCount(0);
  await expect.poll(() => gateway("inCall", groupId, callId, ravi)).toMatchObject({ audioMuted: true, videoMuted: true });

  // The token: sent once, in the address of the socket, to the configured server. Nowhere else.
  const kept = await keptIn(page);
  expect(kept).toContain("Weekend hikers");
  expect(kept).not.toContain("eyJ");
  expect(seen.sockets.filter((url) => url.includes("eyJ")).map((url) => new URL(url).origin)).toEqual(["ws://127.0.0.1:4501"]);
  for (const [where, texts] of Object.entries({ console: seen.console, addresses: seen.addresses, bodies: seen.bodies })) expect(texts.filter((text) => text.includes("eyJ")), where).toEqual([]);

  await leave(other.page).click();
  await expect(other.page).toHaveURL(path);
  await expect(person(page, "Ravi")).toHaveCount(0);
  await leave(page).click();
  await expect(page).toHaveURL(path);
  await expect(page.getByRole("listitem").filter({ hasText: "Video call, started by you" })).toContainText("In the call: you and Ravi");
  expect((await gateway("callAsStored", groupId, callId)).status).toBe("CALL_STATUS_ENDED");
  await other.context.close();
});

test("only the page of a call may use the microphone, the camera and LiveKit", async ({ page, username, context }) => {
  const { groupId, group, path } = await trio(username);
  const callId = await gateway("callAs", groupId, username, "VIDEO");
  await signIn(page, username, path);
  for (const other of ["/groups", group, path, `${group}/events`, `${group}/location`]) {
    const headers = (await context.request.get(other)).headers();
    expect(headers["permissions-policy"], other).toBe("camera=(), microphone=(), geolocation=(self)");
    expect(headers["content-security-policy"], other).not.toContain("4501");
  }
  const headers = (await context.request.get(`${path}/${callId}`)).headers();
  expect(headers["permissions-policy"]).toBe("camera=(self), microphone=(self), geolocation=(self)");
  expect(headers["content-security-policy"]!.split("; ").filter((part) => part.includes("4501"))).toEqual(["connect-src 'self' http://127.0.0.1:4301 ws://127.0.0.1:4501"]);

  // The browser keeps what the first page allowed. So the way in, out and back again are whole pages.
  const mayRecord = () => page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => { stream.getTracks().forEach((track) => track.stop()); return true; }, () => false));
  expect(await mayRecord()).toBe(false);
  await page.getByRole("link", { name: "Open call" }).click();
  await expect(join(page)).toBeEnabled();
  expect(await mayRecord()).toBe(true);
  await page.getByRole("link", { name: "Back to calls" }).click();
  await expect(page.getByRole("link", { name: "Open call" })).toBeVisible();
  await isReady(page);
  expect(await mayRecord()).toBe(false);
  await page.goBack();
  await expect(join(page)).toBeEnabled();
  expect(await mayRecord()).toBe(true);
});

test("a failed connection is explained, and the token stays out of everything the app writes", async ({ username, browser, page }) => {
  const { ravi, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, ravi, "AUDIO");
  await gateway("refuseMedia", username, true);
  const seen = listen(page);
  await signIn(page, username, `${path}/${callId}`);
  await expect(camera(page)).toHaveCount(0); // An audio call.
  await join(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "could not connect you to the call" })).toBeVisible();
  expect(await keptIn(page)).not.toContain("eyJ");
  expect([...seen.addresses, ...seen.bodies].filter((text) => text.includes("eyJ"))).toEqual([]);
  // Chromium itself, not the app, names the address of a socket that fails in the console of this person's own browser.
  expect(seen.console.filter((text) => text.includes("eyJ") && !text.startsWith("WebSocket connection to 'ws://127.0.0.1:4501/rtc/v1?"))).toEqual([]);

  await gateway("refuseMedia", username, false);
  await join(page).click();
  await expect(inside(page)).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "could not" })).toHaveCount(0);

  // The policy alone stops a web request to LiveKit too. Not in `page`, whose test fails on anything that is blocked.
  const other = await another(browser, ravi, `${path}/${callId}`);
  expect(await other.page.evaluate(() => fetch("http://127.0.0.1:4501/rtc/v1/validate").then(() => "sent", () => "blocked"))).toBe("blocked");
  await other.context.close();
  const requests = (await gateway("livekitRequests")).filter((request) => request.kind === "web");
  expect(requests).toEqual([]);
});

test("does not connect to a server that is not the configured one", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, ravi, "AUDIO");
  await signIn(page, username, `${path}/${callId}`);
  await page.route("**/api/v1/groups/*/calls/*/join", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), serverUrl: "wss://livekit.example.com" } });
  });
  const seen = listen(page);
  await join(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "not set up correctly" })).toBeVisible();
  expect(seen.sockets).toEqual([]);
});

test("without LiveKit there is no sign of calls", async ({ username, browser }) => {
  const control = async (name: string, ...args: unknown[]) => ((await (await fetch(`http://127.0.0.1:4102/__test/${name}`, { method: "POST", body: JSON.stringify(args) })).json()) as { result: string }).result;
  await control("register", username, "Asha");
  await control("register", `${username}-r`, "Ravi");
  const groupId = await control("createGroup", "Weekend hikers", [username, `${username}-r`]);
  const eventId = await control("addEvent", groupId, username, "Sunrise walk", 60);
  const context = await browser.newContext({ baseURL: "http://localhost:3101" });
  const page = await context.newPage();
  await signIn(page, username, `/groups/${groupId}`);
  await expect(page.getByRole("link", { name: "Events" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /call/i })).toHaveCount(0);
  await page.goto(`/groups/${groupId}/events/new`);
  await expect(page.getByText("Everybody in the group is notified at the start.")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.goto(`/groups/${groupId}/events/${eventId}`);
  await expect(page.getByRole("button", { name: "Notify everybody now" })).toBeVisible();
  await expect(page.getByRole("button", { name: /call/i })).toHaveCount(0);
  for (const path of ["calls", "calls/some-call"]) {
    await page.goto(`/groups/${groupId}/${path}`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
  const headers = (await context.request.get(`/groups/${groupId}/calls/some-call`)).headers();
  expect(headers["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=(self)");
  await context.close();
});
