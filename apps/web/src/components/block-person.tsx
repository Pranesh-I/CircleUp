"use client";

import type { ReactNode, Ref } from "react";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ConfirmAction } from "./confirm-action";

/** Stop somebody from writing to and inviting this person. By account, or by an invitation that they sent. */
export function BlockPerson({ name, target, accessibleLabel, trigger, ask, onDone }: {
  name: string; target: Schemas["BlockAccountBody"]; accessibleLabel?: string; trigger?: ReactNode; ask?: Ref<() => void>; onDone: () => void;
}) {
  return (
    <ConfirmAction
      label="Block" accessibleLabel={accessibleLabel} variant="secondary" title={`Block ${name}?`} confirm="Block" confirming="Blocking…" trigger={trigger} ask={ask}
      perform={(api, key) => unwrap(api.POST("/v1/me/blocks", { params: { header: withKey(key) }, body: target }))}
      onDone={onDone}
    >
      You no longer see their chat messages, and their invitations to groups no longer appear in CircleUp. In groups that you share, both of you
      stay members, and calls, photos, events and expenses work as before. They are not told. You can unblock them in Settings.
    </ConfirmAction>
  );
}
