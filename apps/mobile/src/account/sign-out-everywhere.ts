import { type ApiClient, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

export const STILL_SHARING = "STILL_SHARING";

/**
 * Ends every session of this account, on this phone last. Fails while this phone is still signed in.
 * The push address of this phone is given up when the session ends: see src/app/_layout.tsx.
 */
export async function signOutEverywhere(api: ApiClient, key: string, phone: { stopSharing: () => Promise<boolean>; signOut: () => Promise<void> }, isSure = false): Promise<void> {
  // First, because it needs the session. Otherwise the last position would stay visible until its time is up.
  if (!isSure && !(await phone.stopSharing())) {
    throw new ApiError(400, STILL_SHARING, "We could not stop sharing your location, so others may still see your last position until the time is up. Try again, or sign out anyway.");
  }
  await unwrap(api.POST("/v1/me/sessions/revoke", { params: { header: withKey(key) } }));
  await phone.signOut();
}
