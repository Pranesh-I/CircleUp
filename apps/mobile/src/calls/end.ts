import { type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";
import { isOver } from "@/lib/calls";

/** The person who started the call and the group's owner. Call checks that again. */
export const canEnd = (call: Schemas["Call"], me: string | undefined, owner: string | undefined) => !!me && !isOver(call) && (call.initiatorAccountId === me || owner === me);

/** For everybody. Repeating it after a lost answer is no failure. */
export const endCall = (api: ApiClient, path: { groupId: string; callId: string }, key: string) => unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/end", { params: { path, header: withKey(key) } }));
