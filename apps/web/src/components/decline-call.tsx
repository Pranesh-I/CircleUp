"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { describeError } from "@/lib/api/errors";
import { Button } from "./ui";
import { useAction } from "./use-action";

/** For somebody whom the call rings. It acts at once: they can still join later. */
export function DeclineCall({ call, onDone }: { call: Pick<Schemas["Call"], "groupId" | "callId">; onDone?: () => void }) {
  const router = useRouter();
  const [done, setDone] = useState(false);
  const { groupId, callId } = call;
  const decline = useAction((api, _: null, key) => unwrap(
    api.POST("/v1/groups/{groupId}/calls/{callId}/decline", { params: { path: { groupId, callId }, header: withKey(key) } }),
  ));
  return (
    <>
      <Button
        variant="danger" disabled={decline.pending || done}
        onClick={() => void decline.run(null, () => {
          setDone(true); // Stays disabled until the page shows the new state.
          (onDone ?? router.refresh)();
        })}
      >
        {decline.pending ? "Declining…" : "Decline"}
      </Button>
      {decline.error !== undefined && <p role="alert" className="basis-full text-sm text-danger">{describeError(decline.error)}</p>}
    </>
  );
}
