import { type ApiClient, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

/** What somebody types, so that nobody deletes an account by touching the wrong button. */
export const WORD = "DELETE";
export const isConfirmed = (text: string) => text.trim() === WORD;

let deleted = false;
/** For the sign-in page, until the app is closed. */
export const wasDeleted = () => deleted;

/** Deletes the account of whoever is signed in, then leaves with `signOut`. Fails only if the account still exists. */
export async function deleteAccount(api: ApiClient, key: string, signOut: () => Promise<void>): Promise<void> {
  try {
    await unwrap(api.DELETE("/v1/me", { params: { header: withKey(key) } }));
  } catch (error) {
    // The answer of an earlier attempt was lost: the account is gone, or suspended. Home would say so, and signing out is right for both.
    if (!(error instanceof ApiError && error.reason === "ACCOUNT_NOT_ACTIVE")) throw error;
    await signOut();
    return;
  }
  deleted = true;
  await signOut();
}
