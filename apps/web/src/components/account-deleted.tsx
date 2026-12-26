"use client";

import { useSyncExternalStore } from "react";
import { Notice } from "./ui";

const KEY = "account-deleted";

/** Remember it for the start page, in this tab only: signing out leads through the provider, which forgets everything else. */
export const noteAccountDeleted = () => sessionStorage.setItem(KEY, "yes");

export function AccountDeletedNotice() {
  const isDeleted = useSyncExternalStore(() => () => undefined, () => sessionStorage.getItem(KEY) !== null, () => false);
  return isDeleted && <Notice>Your account is deleted and you are signed out. We erase the rest of your data within 30 days.</Notice>;
}
