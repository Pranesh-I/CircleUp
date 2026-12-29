import type { Browser, BrowserContext, Page } from "@playwright/test";
import { TOKEN_START } from "../fakes/jwt.ts";
import { APP_WITHOUT_CALLS, expect, gateway, gatewayWithoutCalls, isReady, signIn, test } from "./fixtures";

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

/** Everything the page says to the outside, to look for a token in. */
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

  // Ravi accepts on the group's page.
  const other = await another(browser, ravi, group);
  await other.page.getByRole("alertdialog", { name: "Asha is calling" }).getByRole("button", { name: "Accept" }).click();
  await expect(inside(other.page)).toBeVisible();
  await expect(camera(other.page)).not.toBeChecked(); // Nobody is seen without having asked for it.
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
  expect(kept).not.toContain(TOKEN_START);
  expect(seen.sockets.filter((url) => url.includes(TOKEN_START)).map((url) => new URL(url).origin)).toEqual(["ws://127.0.0.1:4501"]);
  for (const [where, texts] of Object.entries({ console: seen.console, addresses: seen.addresses, bodies: seen.bodies })) expect(texts.filter((text) => text.includes(TOKEN_START)), where).toEqual([]);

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
  expect(await keptIn(page)).not.toContain(TOKEN_START);
  expect([...seen.addresses, ...seen.bodies].filter((text) => text.includes(TOKEN_START))).toEqual([]);
  // Chromium itself, not the app, names the address of a socket that fails in the console of this person's own browser.
  expect(seen.console.filter((text) => text.includes(TOKEN_START) && !text.startsWith("WebSocket connection to 'ws://127.0.0.1:4501/rtc/v1?"))).toEqual([]);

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
  const control = gatewayWithoutCalls;
  await control("register", username, "Asha");
  await control("register", `${username}-r`, "Ravi");
  const groupId = await control("createGroup", "Weekend hikers", [username, `${username}-r`]);
  const eventId = await control("addEvent", groupId, username, "Sunrise walk", 60);
  const context = await browser.newContext({ baseURL: APP_WITHOUT_CALLS });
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

const DAY = 24 * 60;
const callOn = (page: Page) => page.getByRole("region", { name: "Call" });

test("somebody who is called can decline, on the group's page and on the call's", async ({ page, username, browser }) => {
  const { ravi, meera, groupId, group, path } = await trio(username);
  await signIn(page, ravi, group);
  await expect(callOn(page)).toHaveCount(0);
  const callId = await gateway("callAs", groupId, username);
  const ringing = page.getByRole("alertdialog", { name: "Asha is calling" });
  await gateway("failNext", ravi, "declineCall", { status: 503, reason: "UNAVAILABLE" });
  await ringing.getByRole("button", { name: "Decline" }).click();
  await expect(ringing.getByRole("alert")).toContainText("temporarily unavailable");
  await ringing.getByRole("button", { name: "Decline" }).dblclick();
  await expect(ringing).toHaveCount(0);
  await expect(callOn(page)).toContainText("Audio call now"); // It still rings for Meera, and Ravi may change his mind.
  await expect(callOn(page).getByRole("button", { name: "Decline" })).toHaveCount(0);
  await expect(callOn(page).getByRole("link", { name: "Open call" })).toBeVisible();
  expect((await gateway("inCall", groupId, callId, ravi))?.status).toBe("PARTICIPANT_STATUS_DECLINED");

  const other = await another(browser, meera, `${path}/${callId}`);
  await other.page.getByRole("button", { name: "Decline" }).click();
  await expect(other.page).toHaveURL(path);
  await expect(other.page.getByRole("listitem").filter({ hasText: "Audio call, started by Asha" })).toContainText("Nobody joined");
  await expect(callOn(other.page)).toHaveCount(0); // Nobody is left to answer.
  await other.context.close();
});

test("the person who started a call and the owner can end it for everybody, others cannot", async ({ page, username, browser }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, ravi, "VIDEO");
  await gateway("joinAs", groupId, callId, ravi);
  const other = await another(browser, meera, `${path}/${callId}`);
  await join(other.page).click();
  await expect(person(other.page, "Ravi")).toBeVisible();
  await expect(other.page.getByRole("button", { name: "End call for everybody" })).toHaveCount(0);

  await signIn(page, username, `${path}/${callId}`);
  await join(page).click();
  await expect(person(page, "Meera")).toBeVisible();
  await page.getByRole("button", { name: "End call for everybody" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Keep call" }).click();
  await expect(inside(page)).toBeVisible();
  await page.getByRole("button", { name: "End call for everybody" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End call" }).click();
  await expect(page).toHaveURL(path);
  await expect(other.page.getByText("The call has ended.")).toBeVisible();
  await expect(join(other.page)).toHaveCount(0);
  await expect(other.page.locator("video, audio")).toHaveCount(0);
  await other.context.close();
});

test("explains a full call and one that has ended in the meantime", async ({ page, username }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  await gateway("setCallLimit", groupId, 1);
  const callId = await gateway("callAs", groupId, ravi);
  await gateway("joinAs", groupId, callId, ravi);
  await signIn(page, meera, `${path}/${callId}`);
  // After a refusal the page loads the call again. Were it to end before that, the button would be gone before the next press.
  const reloaded = page.waitForResponse((response) => response.request().headers().rsc === "1" && new URL(response.url()).pathname === `${path}/${callId}`);
  await join(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "This call is full" })).toBeVisible();
  await (await reloaded).finished();
  await gateway("endCallAs", groupId, callId, username);
  await join(page).click();
  await expect(page.getByText("The call has ended.")).toBeVisible();
  await expect(join(page)).toHaveCount(0);
});

test("comes back by itself after an interruption, and offers to join again when the connection is lost", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, ravi, "VIDEO");
  await gateway("joinAs", groupId, callId, ravi);
  await signIn(page, username, `${path}/${callId}`);
  const seen = listen(page);
  await join(page).click();
  await expect(person(page, "Asha (you)")).toContainText("Microphone on");
  await gateway("refuseMedia", username, true);
  await gateway("dropMedia", username);
  await expect(page.getByText("The connection is interrupted.")).toBeVisible();
  await expect(leave(page)).toBeEnabled();
  await gateway("refuseMedia", username, false);
  await expect(page.getByText("The connection is interrupted.")).toHaveCount(0);
  await expect(person(page, "Ravi")).toBeVisible();
  // The newer token of the reconnection too was only in the address of the socket.
  expect(await keptIn(page)).not.toContain(TOKEN_START);
  expect([...seen.addresses, ...seen.bodies].filter((text) => text.includes(TOKEN_START))).toEqual([]);

  await gateway("failMedia", username);
  await expect(page.getByRole("alert").filter({ hasText: "connection to the call was lost" })).toBeVisible();
  await page.getByRole("button", { name: "Join again" }).click();
  await expect(inside(page)).toBeVisible();
  await expect(person(page, "Ravi")).toBeVisible();
});

test("a second window takes the call over, and whoever is removed from the group is out", async ({ page, username, browser }) => {
  const { ravi, meera, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, meera);
  await gateway("joinAs", groupId, callId, meera);
  await signIn(page, ravi, `${path}/${callId}`);
  await join(page).click();
  await expect(inside(page)).toBeVisible();
  const other = await another(browser, ravi, `${path}/${callId}`);
  await join(other.page).click();
  await expect(inside(other.page)).toBeVisible();
  await expect(page.getByText("It goes on there.")).toBeVisible();
  await expect(person(other.page, "Ravi")).toHaveCount(1);
  await gateway("removeFromGroup", groupId, ravi);
  await expect(other.page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(other.page.locator("audio")).toHaveCount(0);
  await other.context.close();
});

test("says what is wrong with a microphone or camera, and the call goes on", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, ravi, "VIDEO");
  await gateway("joinAs", groupId, callId, ravi);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (wanted) => { throw new DOMException("No", wanted?.audio ? "NotAllowedError" : "NotFoundError"); };
  });
  await signIn(page, username, `${path}/${callId}`);
  await join(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "does not let CircleUp use the microphone" })).toBeVisible();
  await expect(microphone(page)).not.toBeChecked();
  await camera(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "No camera was found" })).toBeVisible();
  await expect(camera(page)).not.toBeChecked();
  await expect(person(page, "Asha (you)")).toContainText("Microphone off");
});

test("an event's call is joined with microphone and camera off", async ({ page, username }) => {
  const { groupId, group } = await trio(username);
  const eventId = await gateway("addEvent", groupId, username, "Video evening", DAY, { startAction: "START_ACTION_CALL", callKind: "CALL_KIND_VIDEO" });
  await signIn(page, username, `${group}/events/${eventId}`);
  await page.getByRole("button", { name: "Start a call now" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start call" }).click();
  await expect(page.getByText("The call was requested.")).toBeVisible();
  await page.getByRole("link", { name: "Go to calls" }).click();
  await expect(callOn(page)).toContainText("It was started by an event.");
  // It also rings for who started it, and that may already lie above the link.
  await page.goto((await callOn(page).getByRole("link", { name: "Open call" }).getAttribute("href"))!);
  await expect(page.getByText("You join with microphone and camera off")).toBeVisible();
  await expect(page.getByRole("main").getByRole("switch")).toHaveCount(0);
  await join(page).click();
  await expect(inside(page)).toBeVisible();
  await expect(microphone(page)).not.toBeChecked();
  await expect(camera(page)).not.toBeChecked();
  await microphone(page).check();
  await expect(person(page, "Asha (you)")).toContainText("Microphone on");
  await expect.poll(() => gateway("inCall", groupId, page.url().split("/").pop()!, username)).toMatchObject({ audioMuted: false, videoMuted: true });
});

test("warns before the time limit, shows who speaks, and works with the keyboard", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, ravi);
  await gateway("joinAs", groupId, callId, ravi);
  await signIn(page, username, `${path}/${callId}`);
  await join(page).press("Enter");
  await expect(inside(page)).toBeFocused();
  await expect(page.getByText("because a call has a time limit")).toHaveCount(0);
  await expect(microphone(page)).toBeChecked();
  await microphone(page).press("Space");
  await expect(person(page, "Asha (you)")).toContainText("Microphone off");
  await microphone(page).press("Space");
  await expect(person(page, "Asha (you)")).toContainText("Microphone on");
  // The switch keeps the focus, and of several quick presses the last one counts.
  for (let i = 0; i < 3; i++) await page.keyboard.press("Space");
  await expect(microphone(page)).not.toBeChecked();
  await expect(person(page, "Asha (you)")).toContainText("Microphone off");
  await expect.poll(() => gateway("inCall", groupId, callId, username)).toMatchObject({ audioMuted: true });
  for (let i = 0; i < 3; i++) await page.keyboard.press("Space");
  await expect(microphone(page)).toBeChecked();
  await expect(person(page, "Asha (you)")).toContainText("Microphone on");
  await gateway("speakAs", username, true);
  await expect(person(page, "Asha (you)")).toContainText("Speaking");
  await gateway("speakAs", username, false);
  await expect(person(page, "Asha (you)")).toContainText("Microphone on");
  await gateway("setCallDeadline", groupId, callId, 200);
  await page.reload();
  await join(page).click();
  await expect(page.getByText("because a call has a time limit")).toBeVisible();
  await leave(page).press("Enter");
  await expect(page).toHaveURL(path);
});

test("explains a suspended group, a feature that is off, and hides calls from strangers", async ({ page, username }) => {
  const { ravi, groupId, path } = await trio(username);
  const callId = await gateway("callAs", groupId, username);
  await gateway("declineAs", groupId, callId, ravi); // It must not ring: that asks for the call too, and would get the refusals meant for the page.
  await signIn(page, ravi, path);
  for (const [status, reason, text] of [[422, "FEATURE_DISABLED", "Calls are switched off for this group."], [403, "AGE_NOT_ELIGIBLE", "do not meet the age requirement"]] as const) {
    await gateway("failNext", ravi, "getCall", { status, reason });
    await gateway("failNext", ravi, "listCalls", { status, reason });
    await gateway("failNext", ravi, "listCalls", { status, reason });
    await page.goto(`${path}/${callId}`); // The list explains it.
    await expect(page).toHaveURL(path);
    await expect(page.getByText(text)).toBeVisible();
  }
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_SUSPENDED");
  await page.reload();
  await expect(page.getByText("cannot be opened in its current state")).toBeVisible();
  await gateway("setGroupStatus", groupId, "GROUP_STATUS_ACTIVE");
  await gateway("removeFromGroup", groupId, ravi);
  for (const target of [path, `${path}/${callId}`]) {
    await page.goto(target);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});

test("eight people fit a phone, and leaving is always in view", async ({ page, username }) => {
  const others = ["Ravi", "Meera Krishnan", "Tomas", "Lina", "Kofi", "Zoë", "W".repeat(60)];
  await gateway("register", username, "Asha");
  for (const [i, name] of others.entries()) await gateway("register", `${username}-${i}`, name);
  const groupId = await gateway("createGroup", "Weekend hikers", [username, ...others.map((_, i) => `${username}-${i}`)]);
  const callId = await gateway("callAs", groupId, username, "VIDEO");
  await page.setViewportSize({ width: 360, height: 640 });
  await signIn(page, username, `/groups/${groupId}/calls/${callId}`);
  for (const i of others.keys()) await gateway("joinAs", groupId, callId, `${username}-${i}`);
  await join(page).click();
  await expect(page.getByRole("list", { name: "In the call" }).getByRole("listitem")).toHaveCount(8);
  for (const target of [microphone(page), camera(page), leave(page)]) {
    await expect(target).toBeInViewport({ ratio: 1 });
    expect(await target.evaluate((element) => (element.closest("label") ?? element).getBoundingClientRect().height)).toBeGreaterThanOrEqual(56);
  }
  await expect(page.getByRole("button", { name: "End call for everybody" })).toBeInViewport({ ratio: 1 });
  // Nothing hides behind them: the last person on the page can be seen above.
  const last = page.getByRole("list", { name: "In the call" }).getByRole("listitem").last();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const bar = (await page.getByRole("region", { name: "Your microphone and camera" }).boundingBox())!;
  await expect.poll(async () => { const box = (await last.boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(bar.y);
  for (const path of ["", "/calls", `/calls/${callId}`]) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(360);
    await page.goto(`/groups/${groupId}${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});
