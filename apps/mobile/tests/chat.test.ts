import { describe, expect, it } from "vitest";
import { canEdit, loadChat, type Message, merge, namesIn, peopleIn, quoteOf, reactionOf, rowsOf, runsOf, stillOutgoing, toMessage, whoReacted, withoutPerson, withReaction } from "@/chat/chat";
import { createApiClient } from "@/lib/api/client";
import { describeLastSeen } from "@/lib/format";

const FILE = { uri: "file:///lake.png" };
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

it("the list has the newest first, and says where a day and a person begin", () => {
  const rows = rowsOf([say(1), say(2), say(3, { accountId: "me" }), say(4, { accountId: "me" })], ({ sequence }) => (sequence < 4 ? "Monday" : "Tuesday"));
  expect(rows.map(({ message, day, isFirst, isLast }) => [message.id, day, isFirst, isLast])).toEqual([["m4", "Tuesday", true, true], ["m3", undefined, true, true], ["m2", undefined, false, true], ["m1", "Monday", true, false]]);
});

it("a page has numbers and names, and asks for exactly what was wanted", async () => {
  const asked: string[] = [];
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (request) => {
      const url = new URL(request.url);
      asked.push(url.pathname + url.search);
      return Response.json(url.pathname === "/v1/profiles" ? { profiles: [{ accountId: "r", displayName: "Ravi" }] } : {
        messages: [{ messageId: "a", sequence: "9", change: "10", accountId: "r", text: "Hi", deleted: false }, { messageId: "b", sequence: "10", change: "12", accountId: "x", text: "", deleted: true }], latestChange: "12", more: true,
      });
    },
  });
  expect(await loadChat(api, "g", { afterChange: "8" })).toMatchObject({ latestChange: 12, more: true, messages: [{ id: "a", sequence: 9, change: 10, name: "Ravi", isDeleted: false }, { name: "Unknown member", isDeleted: true }] });
  expect(asked[0]).toBe("/v1/groups/g/messages?pageSize=50&afterChange=8");
});

it("says when somebody was here", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const seen = (time?: string) => describeLastSeen(time, now);
  expect([seen(), seen("2026-12-26T11:59:30Z"), seen("2026-12-26T11:15:00Z"), seen("2026-12-26T01:00:00Z")]).toEqual([undefined, "Last seen less than a minute ago", "Last seen 45 min ago", "Last seen 11 h ago"]);
  expect(seen("2026-12-20T12:00:00Z")).toBe("Last seen 20 Dec 2026");
});
