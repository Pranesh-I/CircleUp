import { beforeEach, expect, it } from "vitest";
import { countNew, forgetUnread, loadUnread, markSeen, shortCount, spokenNew, unreadIn } from "@/groups/unread";
import { chatOf, pageOf } from "@/push/tap";
import { fakeApi, offline } from "./helpers";

beforeEach(forgetUnread);

it("knows the new messages of each group, until somebody reads them", async () => {
  await loadUnread(fakeApi({ chats: [{ groupId: "a", count: 3 }, { groupId: "b", count: 1 }] }).api);
  expect([unreadIn("a"), unreadIn("b"), unreadIn("c")]).toEqual([3, 1, 0]);
  markSeen("a");
  expect([unreadIn("a"), unreadIn("b")]).toEqual([0, 1]);
});
it("keeps what is known without a connection", async () => {
  await loadUnread(fakeApi({ chats: [{ groupId: "a", count: 3 }] }).api);
  await loadUnread(fakeApi(offline()).api);
  expect(unreadIn("a")).toBe(3);
});
it("counts in words", () => {
  expect([1, 2, 99, 100].map(countNew)).toEqual(["1 new message", "2 new messages", "99 new messages", "more than 99 new messages"]);
  expect([shortCount(99), shortCount(100), spokenNew(0), spokenNew(1)]).toEqual(["99", "99+", "", ", 1 new message"]);
});
it("opens the chat of a pressed notification, and nothing else", () => {
  const group_id = "0193f0a0-aaaa-7000-8000-000000000001";
  expect(chatOf({ kind: "CHAT_MESSAGE", group_id })).toBe(group_id);
  expect(pageOf({ kind: "SETTLEMENT_CHANGED", group_id })).toEqual({ groupId: group_id, page: "expenses" });
  expect([chatOf({ kind: "SETTLEMENT_CHANGED", group_id }), pageOf({ kind: "toString", group_id })]).toEqual([undefined, undefined]);
  for (const data of [undefined, null, "x", {}, { kind: "EVENT_REMINDER", group_id }, { kind: "CHAT_MESSAGE" }, { kind: "CHAT_MESSAGE", group_id: "../settings" }]) expect(chatOf(data)).toBeUndefined();
});
