import "server-only";
import { redirect } from "next/navigation";
import { ApiError } from "@/lib/api/errors";

/** States of a group or its rules, not failures. A list page explains them. */
export function closedReason(error: unknown): "FEATURE_DISABLED" | "GROUP_NOT_ACTIVE" | undefined {
  return error instanceof ApiError && (error.reason === "FEATURE_DISABLED" || error.reason === "GROUP_NOT_ACTIVE") ? error.reason : undefined;
}

/** For the pages below a list page: go there when the group or its rules no longer allow looking at this. */
export async function openOr<T>(listPath: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (closedReason(error)) redirect(listPath);
    throw error;
  }
}
