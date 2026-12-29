"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { unwrap, withKey } from "@/lib/api/client";
import { ErrorNotice } from "./error-notice";
import { toast } from "./toasts";
import { Button } from "./ui";
import { useAction } from "./use-action";

export function UnblockPerson({ accountId, name }: { accountId: string; name: string }) {
  const router = useRouter();
  const [isDone, setDone] = useState(false);
  const { run, pending, error } = useAction((api, id: string, key) => unwrap(api.DELETE("/v1/me/blocks/{accountId}", { params: { path: { accountId: id }, header: withKey(key) } })));
  return (
    <div>
      <ErrorNotice error={error} />
      <Button
        variant="secondary" aria-label={`Unblock ${name}`} disabled={pending || isDone}
        onClick={() => void run(accountId, () => { setDone(true); toast(`${name} is no longer blocked.`); router.refresh(); })}
      >
        {pending ? "Unblocking…" : "Unblock"}
      </Button>
    </div>
  );
}
