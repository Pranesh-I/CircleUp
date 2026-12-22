"use client";

import { usePathname } from "next/navigation";
import { ApiError, describeError } from "@/lib/api/errors";
import { loginHref } from "@/lib/return-to";
import { Notice } from "./ui";

/** What went wrong and what to do about it. Never navigates away, so typed text is not lost. */
export function ErrorNotice({ error }: { error: unknown }) {
  const path = usePathname();
  if (!error) return null;
  const isApiError = error instanceof ApiError;
  return (
    <Notice tone="danger">
      {describeError(error)}
      {isApiError && error.status === 401 && <> <a className="font-medium underline" href={loginHref(path)}>Sign in</a></>}
      {isApiError && error.status >= 500 && error.requestId && <span className="mt-1 block text-sm">Reference: {error.requestId}</span>}
    </Notice>
  );
}
