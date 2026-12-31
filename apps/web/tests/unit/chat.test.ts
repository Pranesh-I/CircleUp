// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { canEdit, type Message, merge, namesIn, peopleIn, quoteOf, reactionOf, runsOf, stillOutgoing, toMessage, whoReacted, withoutPerson, withReaction } from "@/lib/chat";
import { FakeGateway } from "../fakes/gateway.ts";
import type { FakeOidc } from "../fakes/oidc.ts";
import { Browser, signIn, startOidc } from "./helpers";

const FILE = { file: new File(["x"], "lake.png") };
const say = (sequence: number, values: Partial<Message> = {}): Message => ({ id: `m${sequence}`, sequence, change: sequence, accountId: "ravi", name: "Ravi", text: `text ${sequence}`, isDeleted: false, isHidden: false, isEdited: false, photoId: "", reactions: [], ...values });
const gone = (sequence: number, change: number) => say(sequence, { change, text: "", isDeleted: true });
const ids = (messages: Message[]) => messages.map(({ id }) => id);

describe("merge", () => {
  it("keeps the order of the conversation, and every message once", () => {
    expect(ids(merge([say(1), say(2)], [say(3), say(2)], false))).toEqual(["m1", "m2", "m3"]);
    expect(ids(merge([say(5), say(6)], [say(3), say(4)], false))).toEqual(["m3", "m4", "m5", "m6"]);
  });
  it("lets the later change count, whatever comes first", () => {
    expect(merge([say(1), say(2)], [gone(1, 3)], false)[0]!.isDeleted).toBe(true);
    expect(merge([gone(1, 3), say(2)], [say(1)], false)[0]!.isDeleted).toBe(true);
  });
  it("leaves out a change of a message that is not loaded", () => {
    expect(ids(merge([say(5)], [gone(2, 9), say(6)], true))).toEqual(["m5", "m6"]);
    expect(ids(merge([say(5)], [gone(2, 9)], false))).toEqual(["m2", "m5"]);
  });
});

it("a message whose answer was lost does not stand there twice", () => {
  const mine = (sequence: number, text: string) => say(sequence, { accountId: "me", text });
  const outgoing = [{ key: "a", text: "ok" }, { key: "b", text: "ok" }, { key: "c", text: "later" }];
  expect(stillOutgoing(outgoing, [mine(1, "ok")], [mine(1, "ok"), mine(2, "ok"), say(3, { text: "later" })], "me").map(({ key }) => key)).toEqual(["b", "c"]);
});

describe("answers, reactions, edited messages and photos", () => {
  const ravi = { accountId: "ravi", name: "Ravi" };
  const mine = { accountId: "me", name: "Asha" };
  const quote = { id: "m1", accountId: "ravi", name: "Ravi", text: "old", photoId: "" };

  it("an answer shows what the message above it says now", () => {
    const answer = say(2, { quote });
    expect(quoteOf(answer, [])).toBe(quote);
    expect(quoteOf(answer, [say(1, { text: "new" })])).toMatchObject({ accountId: "ravi", text: "new" });
    expect(quoteOf(answer, [gone(1, 3)])).toMatchObject({ accountId: "", text: "" });
    expect(quoteOf(answer, [say(1, { isHidden: true })])).toMatchObject({ accountId: "", text: "" });
    expect(quoteOf(say(3), [say(1)])).toBeUndefined();
  });
  it("everybody has one reaction", () => {
    const one = withReaction([], ravi, "CHAT_REACTION_KIND_HEART");
    const two = withReaction(one, mine, "CHAT_REACTION_KIND_HEART");
    expect(whoReacted(two, "me")).toBe("❤️ Ravi, You");
    const changed = withReaction(two, mine, "CHAT_REACTION_KIND_SAD");
    expect([whoReacted(changed, "me"), reactionOf(changed, "me")]).toEqual(["❤️ Ravi  😢 You", "CHAT_REACTION_KIND_SAD"]);
    expect(withReaction(changed, mine, undefined)).toEqual(one);
  });
  it("nothing of a blocked person stays, also not in answers and reactions", () => {
    const [bad, answer] = withoutPerson([say(1, { photoId: "p" }), say(2, { accountId: "me", quote, reactions: withReaction([], ravi, "CHAT_REACTION_KIND_LAUGH") })], "ravi");
    expect(bad).toMatchObject({ text: "", photoId: "", isHidden: true });
    expect(answer).toMatchObject({ text: "text 2", isHidden: false, quote: { accountId: "", text: "" }, reactions: [] });
  });
  it("a message can be edited for 15 minutes", () => {
    const message = say(1, { time: "2026-12-31T10:00:00Z" });
    const at = (time: string) => canEdit(message, Date.parse(time));
    expect([at("2026-12-31T10:14:59Z"), at("2026-12-31T10:15:00Z"), canEdit(say(1)), canEdit({ ...message, isDeleted: true }, Date.parse("2026-12-31T10:01:00Z"))]).toEqual([true, false, false, false]);
  });
  it("a photo has arrived only once it is in the album", () => {
    const arrived = [say(1, { accountId: "me", text: "", photoId: "p1" })];
    const waiting = [{ key: "a", text: "", photo: FILE }, { key: "b", text: "", photo: { ...FILE, id: "p1" } }, { key: "c", text: "" }];
    expect(stillOutgoing(waiting, [], arrived, "me").map(({ key }) => key)).toEqual(["a", "c"]);
  });
  it("names come from everything that is on the screen, and kinds that this app does not know are left out", () => {
    const message = { messageId: "a", sequence: "9", change: "12", accountId: "me", text: "Hi", deleted: false, hidden: false, photoId: "", editTime: "2026-12-31T10:00:00Z",
      quote: { messageId: "m1", accountId: "x", text: "old", photoId: "" }, reactions: [{ kind: "CHAT_REACTION_KIND_HEART" as const, accountIds: ["ravi"] }, { kind: "NEW" as never, accountIds: ["y"] }] };
    expect(peopleIn([message])).toEqual(["me", "x", "ravi", "y"]);
    expect(toMessage(message, namesIn([say(1, { accountId: "x", name: "Xenia", reactions: withReaction([], ravi, "CHAT_REACTION_KIND_SAD") })]))).toMatchObject({ isEdited: true, quote: { name: "Xenia" }, reactions: [{ people: [ravi] }] });
  });
});

it("messages of one person on one day belong together", () => {
  const day = ({ sequence }: Message) => (sequence < 4 ? "Monday" : "Tuesday");
  const runs = runsOf([say(1), say(2), say(3, { accountId: "me" }), say(4, { accountId: "me" }), say(5)], day);
  expect(runs.map((run) => [run.day, run.isNewDay, ids(run.messages)])).toEqual([["Monday", true, ["m1", "m2"]], ["Monday", false, ["m3"]], ["Tuesday", true, ["m4"]], ["Tuesday", false, ["m5"]]]);
});

describe("the routes that pages ask by themselves", () => {
  let oidc: FakeOidc;
  let gateway: FakeGateway;
  let browser: Browser;
  let csrf: Record<string, string>;
  let groupId: string;
  let count = 0;

  beforeAll(async () => {
    oidc = await startOidc();
    gateway = await new FakeGateway(oidc).start();
    vi.stubEnv("GATEWAY_URL", gateway.origin);
  });
  afterAll(() => Promise.all([oidc.stop(), gateway.stop()]));
  beforeEach(async () => {
    count += 1;
    gateway.register(`reader${count}`, "Asha");
    gateway.register(`writer${count}`, "Ravi");
    groupId = gateway.createGroup("Hikers", [`writer${count}`, `reader${count}`]);
    browser = new Browser();
    await signIn(browser, oidc, `reader${count}`);
    const { sessions } = await import("@/server/session");
    csrf = { "x-csrf-token": (await sessions().peek(browser.cookies.get("circleup_session")!))!.csrfToken };
  });
  const look = async (query: string, headers = csrf, id = groupId) => {
    const { GET } = await import("@/app/api/chat/[groupId]/route");
    const response = await GET(browser.request(`/api/chat/${id}${query}`, { headers }), { params: Promise.resolve({ groupId: id }) });
    return { status: response.status, body: await response.json() as { messages: Message[]; latestChange: number; more: boolean } };
  };

  it("give what changed, with the names", async () => {
    gateway.sayAs(groupId, `writer${count}`, "one");
    gateway.sayAs(groupId, `writer${count}`, "two");
    const { body } = await look("?after=1");
    expect(body).toMatchObject({ latestChange: 2, more: false, messages: [{ sequence: 2, name: "Ravi", text: "two", isDeleted: false }] });
    expect((await look("?before=2")).body.messages.map(({ text }) => text)).toEqual(["one"]);
  });
  it("refuse everything else", async () => {
    for (const query of ["", "?after=x", "?after=1&before=2", "?pageSize=5"]) expect((await look(query)).status).toBe(404);
    expect((await look("?after=0", {} as typeof csrf)).status).toBe(403);
    expect((await look("?after=0", csrf, "another-group")).status).toBe(403);
    browser = new Browser();
    expect((await look("?after=0")).status).toBe(401);
  });
  it("say that somebody is here, only from our own page", async () => {
    const { POST } = await import("@/app/api/presence/route");
    const tell = (headers: Record<string, string>) => POST(browser.request("/api/presence", { method: "POST", headers }));
    expect((await tell(csrf)).status).toBe(403);
    expect(gateway.requests.filter(({ username, operation }) => username === `reader${count}` && operation === "reportPresence")).toHaveLength(0);
    const { config } = await import("@/server/config");
    expect((await tell({ ...csrf, origin: config().appOrigin })).status).toBe(200);
    expect(gateway.requests.filter(({ username, operation }) => username === `reader${count}` && operation === "reportPresence")).toHaveLength(1);
  });
  it("somebody who still has to register gets no error", async () => {
    browser = new Browser();
    await signIn(browser, oidc, `new${count}`);
    const { sessions } = await import("@/server/session");
    const { config } = await import("@/server/config");
    const { POST } = await import("@/app/api/presence/route");
    const token = (await sessions().peek(browser.cookies.get("circleup_session")!))!.csrfToken;
    expect((await POST(browser.request("/api/presence", { method: "POST", headers: { "x-csrf-token": token, origin: config().appOrigin } }))).status).toBe(200);
  });
});
