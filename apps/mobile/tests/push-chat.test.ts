import { expect, it, vi } from "vitest";
import { clearChat, isOpen, openChat } from "@/push/chat";

const GROUP = "0b7e3a52-8f0e-4b1c-9a55-1d2c3e4f5a6b", OTHER = "1b7e3a52-8f0e-4b1c-9a55-1d2c3e4f5a6b";

it("knows the conversation on the screen", () => {
  expect(isOpen(undefined)).toBe(false);
  openChat(GROUP);
  expect([isOpen(GROUP), isOpen(OTHER), isOpen(undefined)]).toEqual([true, false, false]);
  openChat(undefined);
  expect(isOpen(GROUP)).toBe(false);
});

it("takes away only the notification of this conversation, whoever showed it", async () => {
  const ids = [`chat-${GROUP}`, `expo-notifications://foreign_notifications?tag=chat-${GROUP}&id=0`, `chat-${OTHER}`, "something else"];
  const dismissNotificationAsync = vi.fn(async (_: string) => undefined);
  await clearChat({ getPresentedNotificationsAsync: async () => ids.map((identifier) => ({ request: { identifier } })), dismissNotificationAsync }, GROUP);
  expect(dismissNotificationAsync.mock.calls.flat()).toEqual(ids.slice(0, 2));
});

it("never fails", async () => {
  await expect(clearChat({ getPresentedNotificationsAsync: () => Promise.reject(new Error("no")), dismissNotificationAsync: async () => undefined }, GROUP)).resolves.toBeUndefined();
});
