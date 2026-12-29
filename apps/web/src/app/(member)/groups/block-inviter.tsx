"use client";

import { useRouter } from "next/navigation";
import { BlockPerson } from "@/components/block-person";
import { toast } from "@/components/toasts";

export function BlockInviter({ invitationId, name }: { invitationId: string; name: string }) {
  const router = useRouter();
  return <BlockPerson name={name} accessibleLabel={`Block ${name}`} target={{ invitationId }} onDone={() => { toast("They are blocked."); router.refresh(); }} />;
}
