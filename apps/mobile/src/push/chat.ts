/** What this file needs from expo-notifications. */
export interface Shown {
  getPresentedNotificationsAsync(): Promise<{ request: { identifier: string } }[]>;
  dismissNotificationAsync(identifier: string): Promise<void>;
}

/** The conversation on the screen. Its own messages need no notification. */
let open: string | undefined;
export const openChat = (groupId: string | undefined) => { open = groupId; };
export const isOpen = (groupId: string | undefined) => groupId !== undefined && groupId === open;

/** Somebody looks at this conversation, so its notification has done its work. Never fails. */
export async function clearChat(shown: Shown, groupId: string): Promise<void> {
  try {
    // The server's tag. Android shows some notifications itself; their identifier is an address that contains the tag.
    const mine = (await shown.getPresentedNotificationsAsync()).filter(({ request }) => request.identifier.includes(`chat-${groupId}`));
    await Promise.all(mine.map(({ request }) => shown.dismissNotificationAsync(request.identifier)));
  } catch {
    // It stays until somebody wipes it away.
  }
}
