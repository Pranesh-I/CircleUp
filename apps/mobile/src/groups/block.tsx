import { api } from "@/auth";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ConfirmDialog } from "@/ui/forms";

/** Stop somebody from writing to and inviting this person. By account, or by an invitation that they sent. */
export function BlockDialog({ name, target, isOpen, onClose, onDone }: { name: string; target: Schemas["BlockAccountBody"]; isOpen: boolean; onClose: () => void; onDone: () => void }) {
  return (
    <ConfirmDialog
      isOpen={isOpen} onClose={onClose} kind="ordinary" title={`Block ${name}?`} confirm="Block" confirming="Blocking"
      explanation={"You no longer see their chat messages, and their invitations to groups no longer appear in CircleUp. In groups that you share, both of you stay members, and calls, photos, events and expenses work as before. "
        + "They are not told. You can unblock them in Settings."}
      perform={(key) => unwrap(api.POST("/v1/me/blocks", { params: { header: withKey(key) }, body: target }))} onDone={onDone}
    />
  );
}

export const unblock = (accountId: string, key: string) => unwrap(api.DELETE("/v1/me/blocks/{accountId}", { params: { path: { accountId }, header: withKey(key) } }));
