import { type ApiClient, unwrap, withKey } from "@/lib/api/client";

/** What Identity accepts. */
export const NAME_LENGTH = 100;

export const saveName = (api: ApiClient, displayName: string, key: string) => unwrap(api.PATCH("/v1/me", { params: { header: withKey(key) }, body: { displayName } }));
