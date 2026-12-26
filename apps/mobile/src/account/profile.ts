import { type ApiClient, unwrap, withKey } from "@/lib/api/client";
import type { ContactAddress } from "@/lib/contact";

/** What Identity accepts. */
export const NAME_LENGTH = 100;

export const saveName = (api: ApiClient, displayName: string, key: string) => unwrap(api.PATCH("/v1/me", { params: { header: withKey(key) }, body: { displayName } }));

/** Also for another code, to an address that waits for one. */
export const requestCode = (api: ApiClient, { kind, address }: ContactAddress, key: string) => unwrap(
  api.POST("/v1/me/contacts", { params: { header: withKey(key) }, body: { kind: kind === "email" ? "CONTACT_KIND_EMAIL" : "CONTACT_KIND_PHONE", address } }),
);

export const confirmCode = (api: ApiClient, contactId: string, code: string, key: string) => unwrap(
  api.POST("/v1/me/contacts/{contactId}/confirm", { params: { path: { contactId }, header: withKey(key) }, body: { code } }),
);
