"use client";

import { useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import { Button, Card } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CLOSED } from "@/lib/calls";
import { loadPage } from "@/lib/load-page";

const KINDS = [["CALL_KIND_AUDIO", "Start an audio call", "call"], ["CALL_KIND_VIDEO", "Start a video call", "video"]] as const satisfies [Schemas["CallKind"], string, "call" | "video"][];

/** If a call goes on already, the API returns that one, and this leads there. */
export function StartCall({ groupId }: { groupId: string }) {
  const [started, setStarted] = useState(false);
  const start = useAction((api, kind: Schemas["CallKind"], key) => unwrap(
    api.POST("/v1/groups/{groupId}/calls", { params: { path: { groupId }, header: withKey(key) }, body: { kind } }),
  ));
  return (
    <Card title="Talk to everybody">
      <p className="mb-4 text-muted">It rings for all members at once. Up to 8 people can be in a call, for up to an hour.</p>
      <ErrorNotice error={start.error} messages={CLOSED} />
      <div className="flex flex-wrap gap-3">
        {KINDS.map(([kind, label, icon]) => (
          <Button
            key={kind} variant="secondary" disabled={start.pending || started}
            onClick={() => void start.run(kind, ({ call }) => {
              setStarted(true); // Stays disabled while the next page loads.
              loadPage(`/groups/${groupId}/calls${call ? `/${call.callId}` : ""}`);
            })}
          >
            <Icon name={icon} />{label}
          </Button>
        ))}
      </div>
    </Card>
  );
}
