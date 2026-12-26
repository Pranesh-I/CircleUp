"use client";

import { type ApiClient, unwrap, withKey } from "@/lib/api/client";
import { ConfirmAction } from "./confirm-action";
import { useOutcome } from "./outcome";

const WRITES = {
  account: {
    suspend: (api: ApiClient, accountId: string, reason: string, key: string) => unwrap(api.POST("/v1/admin/accounts/{accountId}/suspend", { params: { path: { accountId }, header: withKey(key) }, body: { reason } })),
    reinstate: (api: ApiClient, accountId: string, reason: string, key: string) => unwrap(api.POST("/v1/admin/accounts/{accountId}/reinstate", { params: { path: { accountId }, header: withKey(key) }, body: { reason } })),
    suspended: "They cannot use CircleUp from the next request on. Their calls and location sharing end within 5 seconds. Their data and groups stay.",
    reinstated: "They can use CircleUp again at once. Calls and location sharing that ended do not start again.",
    messages: { ACCOUNT_NOT_ACTIVE: "This account was deleted, so its status cannot change." } as Record<string, string>,
  },
  group: {
    suspend: (api: ApiClient, groupId: string, reason: string, key: string) => unwrap(api.POST("/v1/admin/groups/{groupId}/suspend", { params: { path: { groupId }, header: withKey(key) }, body: { reason } })),
    reinstate: (api: ApiClient, groupId: string, reason: string, key: string) => unwrap(api.POST("/v1/admin/groups/{groupId}/reinstate", { params: { path: { groupId }, header: withKey(key) }, body: { reason } })),
    suspended: "Its calls and location sharing end within 5 seconds. Members, also the owner, can then only leave, stop sharing and settle their own debts.",
    reinstated: "Its members can use it again at once, if it has enough members. Calls and location sharing that ended do not start again.",
    messages: { GROUP_NOT_ACTIVE: "This group was closed, so its status cannot change." } as Record<string, string>,
  },
};

/** `isInList`: a short label, because the row says who or what it is about. */
export function Suspension({ what, id, name, isSuspended, isInList }: { what: keyof typeof WRITES; id: string; name: string; isSuspended: boolean; isInList?: boolean }) {
  const say = useOutcome();
  const { suspend, reinstate, suspended, reinstated, messages } = WRITES[what];
  return (
    <ConfirmAction
      label={`${isSuspended ? "Reinstate" : "Suspend"}${isInList ? "" : ` this ${what}`}`} accessibleLabel={isInList ? `${isSuspended ? "Reinstate" : "Suspend"} ${name}` : undefined}
      variant={isSuspended || isInList ? "secondary" : "danger"} confirmVariant={isSuspended ? "primary" : "danger"} version={String(isSuspended)}
      title={isSuspended ? `Reinstate ${name}?` : `Suspend ${name}?`} reason="Reason" confirm={isSuspended ? "Reinstate now" : "Suspend now"} confirming={isSuspended ? "Reinstating" : "Suspending"}
      perform={(api, key, reason) => (isSuspended ? reinstate : suspend)(api, id, reason, key)} messages={messages}
      onDone={() => say(isSuspended ? `${name} was reinstated.` : `${name} was suspended.`)}
    >
      <p>{isSuspended ? reinstated : suspended}</p>
    </ConfirmAction>
  );
}
