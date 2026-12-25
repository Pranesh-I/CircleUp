import "server-only";
import type { paths } from "@/lib/api/schema";

type Writable = "post" | "put" | "patch" | "delete";
/** `METHOD /path` for every operation that exists in the contract. */
type Operation = { [P in keyof paths]: { [M in Writable]: paths[P][M] extends { responses: unknown } ? `${Uppercase<M>} ${P}` : never }[Writable] }[keyof paths];

/**
 * The only operations a browser can reach. Pages read data on the server, so these are writes, and only those that a
 * screen really uses. What this administrator may do is decided by the services, on every request.
 */
const ALLOWED: readonly Operation[] = [
  "POST /v1/admin/rules",
  "POST /v1/admin/accounts/{accountId}/suspend",
  "POST /v1/admin/accounts/{accountId}/reinstate",
  "POST /v1/admin/groups/{groupId}/suspend",
  "POST /v1/admin/groups/{groupId}/reinstate",
  "POST /v1/admin/reports/{reportId}/review",
  "POST /v1/admin/reports/{reportId}/resolve",
  "POST /v1/admin/reports/{reportId}/photo/view",
  "POST /v1/admin/reports/{reportId}/photo/delete",
  "POST /v1/organizations",
  "PATCH /v1/organizations/{organizationId}",
  "PUT /v1/organizations/{organizationId}/members/{accountId}",
  "DELETE /v1/organizations/{organizationId}/members/{accountId}",
  "POST /v1/organizations/{organizationId}/invitations",
  "DELETE /v1/organizations/{organizationId}/invitations/{invitationId}",
];

const PATTERNS = ALLOWED.map((operation) => {
  const [method, path] = operation.split(" ") as [string, string];
  return { method, pattern: new RegExp(`^${path.replace(/\{\w+\}/g, "[A-Za-z0-9_-]{1,128}")}$`) };
});

export function isAllowed(method: string, path: string): boolean {
  return PATTERNS.some((route) => route.method === method && route.pattern.test(path));
}
