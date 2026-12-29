"use client";

import { useRouter } from "next/navigation";
import { ConfirmAction } from "@/components/confirm-action";
import { unwrap, withKey } from "@/lib/api/client";

export function VoidExpense({ groupId, expenseId, description }: { groupId: string; expenseId: string; description: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      label="Void expense" title={`Void “${description}”?`} confirm="Void" confirming="Voiding…" isHeld
      perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/expenses/{expenseId}", { params: { path: { groupId, expenseId }, header: withKey(key) } }))}
      onDone={() => router.refresh()}
    >
      It stays in the list, marked as voided, and its debts are taken back. If somebody has already paid their share, you will owe it back to them. This cannot be undone.
    </ConfirmAction>
  );
}
