import "server-only";
import type { paths } from "@/lib/api/schema";

type Writable = "post" | "put" | "patch" | "delete";
/** `METHOD /path` for every operation that exists in the contract. */
type Operation = { [P in keyof paths]: { [M in Writable]: paths[P][M] extends { responses: unknown } ? `${Uppercase<M>} ${P}` : never }[Writable] }[keyof paths];

/**
 * The only operations a browser can reach. Pages read data on the server, so these are writes.
 * Administration belongs to the separate admin portal and must not be added here.
 */
const ALLOWED: readonly Operation[] = [
  "POST /v1/accounts",
  "PATCH /v1/me",
  "DELETE /v1/me",
  "POST /v1/me/contacts",
  "POST /v1/me/contacts/{contactId}/confirm",
  "POST /v1/me/sessions/revoke",
  "POST /v1/me/blocks",
  "DELETE /v1/me/blocks/{accountId}",
  "PUT /v1/me/notification-preferences",
  "PUT /v1/me/muted-groups/{groupId}",
  "POST /v1/groups",
  "PATCH /v1/groups/{groupId}",
  "POST /v1/groups/{groupId}/invitations",
  "DELETE /v1/groups/{groupId}/invitations/{invitationId}",
  "POST /v1/groups/{groupId}/leave",
  "POST /v1/groups/{groupId}/transfer-ownership",
  "DELETE /v1/groups/{groupId}/members/{accountId}",
  "POST /v1/groups/{groupId}/messages",
  "PATCH /v1/groups/{groupId}/messages/{messageId}",
  "PUT /v1/groups/{groupId}/messages/{messageId}/reaction",
  "DELETE /v1/groups/{groupId}/messages/{messageId}",
  "POST /v1/groups/{groupId}/messages/read",
  "POST /v1/groups/{groupId}/uploads",
  "POST /v1/groups/{groupId}/uploads/{uploadId}/complete",
  "DELETE /v1/groups/{groupId}/uploads/{uploadId}",
  "DELETE /v1/groups/{groupId}/photos/{photoId}",
  "POST /v1/groups/{groupId}/photos/{photoId}/download-url",
  "POST /v1/groups/{groupId}/photos/move",
  "POST /v1/groups/{groupId}/folders",
  "PATCH /v1/groups/{groupId}/folders/{folderId}",
  "DELETE /v1/groups/{groupId}/folders/{folderId}",
  "POST /v1/groups/{groupId}/expenses",
  "PUT /v1/groups/{groupId}/expenses/{expenseId}",
  "DELETE /v1/groups/{groupId}/expenses/{expenseId}",
  "POST /v1/groups/{groupId}/debts/{debtorAccountId}/remind",
  "POST /v1/groups/{groupId}/settlements",
  "POST /v1/groups/{groupId}/settlements/{settlementId}/confirm",
  "POST /v1/groups/{groupId}/settlements/{settlementId}/reject",
  "POST /v1/groups/{groupId}/settlements/{settlementId}/cancel",
  "POST /v1/groups/{groupId}/events",
  "PATCH /v1/groups/{groupId}/events/{eventId}",
  "POST /v1/groups/{groupId}/events/{eventId}/cancel",
  "POST /v1/groups/{groupId}/events/{eventId}/call-or-notify",
  "PUT /v1/groups/{groupId}/events/{eventId}/rsvp",
  "PUT /v1/groups/{groupId}/events/{eventId}/journey",
  "POST /v1/groups/{groupId}/polls",
  "PUT /v1/groups/{groupId}/polls/{pollId}/vote",
  "POST /v1/groups/{groupId}/polls/{pollId}/close",
  "POST /v1/groups/{groupId}/calls",
  "POST /v1/groups/{groupId}/calls/{callId}/join",
  "POST /v1/groups/{groupId}/calls/{callId}/decline",
  "POST /v1/groups/{groupId}/calls/{callId}/leave",
  "POST /v1/groups/{groupId}/calls/{callId}/end",
  "PUT /v1/groups/{groupId}/calls/{callId}/media-state",
  "POST /v1/groups/{groupId}/location/sessions",
  "POST /v1/groups/{groupId}/location/sessions/{sessionId}/stop",
  "POST /v1/groups/{groupId}/location/sessions/{sessionId}/positions",
  "POST /v1/groups/{groupId}/location/pins",
  "DELETE /v1/groups/{groupId}/location/pins/{pinId}",
  "POST /v1/reports",
  "POST /v1/invitations/resolve",
  "POST /v1/invitations/accept",
  "POST /v1/invitations/decline",
];

const PATTERNS = ALLOWED.map((operation) => {
  const [method, path] = operation.split(" ") as [string, string];
  return { method, pattern: new RegExp(`^${path.replace(/\{\w+\}/g, "[A-Za-z0-9_-]{1,128}")}$`) };
});

export function isAllowed(method: string, path: string): boolean {
  return PATTERNS.some((route) => route.method === method && route.pattern.test(path));
}
