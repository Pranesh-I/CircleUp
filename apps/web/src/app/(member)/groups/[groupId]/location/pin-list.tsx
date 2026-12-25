"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Button, Field, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { currentPosition, formatPlace } from "@/lib/device-position";
import { formatTime } from "@/lib/format";

type Position = Schemas["Position"];
const UNCLEAR = "We do not know whether the pin was saved. Check the list before you try again.";

export function PinList({ groupId, me, nameOf, pins, canAdd, show, middle }: {
  groupId: string; me: string; nameOf: (accountId: string) => string; pins: Schemas["Pin"][]; canAdd: boolean;
  show?: (position: Position) => void;
  /** The middle of the map, if there is one. */
  middle?: () => Position | undefined;
}) {
  const router = useRouter();
  const label = useRef<HTMLInputElement>(null);
  const [added, setAdded] = useState(false);
  const add = useAction(async (api, { text, position }: { text: string; position?: Position }, key) => unwrap(
    api.POST("/v1/groups/{groupId}/location/pins", { params: { path: { groupId }, header: withKey(key) }, body: { label: text, position: position ?? await currentPosition() } }),
  ));

  function pin(position?: Position) {
    setAdded(false);
    void add.run({ text: label.current!.value.trim(), position }, () => {
      label.current!.value = "";
      setAdded(true);
      router.refresh();
    }, (error) => { if (error instanceof ApiError && error.isAmbiguous) router.refresh(); });
  }

  return (
    <>
      {pins.length === 0 ? <p className="mb-4 text-muted">There are no pins.</p> : (
        <ul className="mb-4 divide-y divide-line">
          {pins.map(({ pinId, accountId, label: text, position, expireTime }) => {
            const title = text || "Pin without a label";
            return (
              <li key={pinId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words">{title}</p>
                  <p className="text-sm break-words text-muted">{nameOf(accountId)}, until {formatTime(expireTime)}</p>
                  {position && <p className="text-sm text-muted">{formatPlace(position)}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {show && position && <Button variant="secondary" aria-label={`Show ${title} on the map`} onClick={() => show(position)}>Show on map</Button>}
                  {accountId === me && (
                    <ConfirmAction
                      label="Delete" accessibleLabel={`Delete ${title}`} title={`Delete "${title}"?`} confirm="Delete pin" confirming="Deleting…"
                      perform={(api, key) => unwrap(api.DELETE("/v1/groups/{groupId}/location/pins/{pinId}", { params: { path: { groupId, pinId }, header: withKey(key) } }))}
                      onDone={() => router.refresh()}
                      messages={{ NOT_FOUND: "This pin is already gone." }}
                    >
                      Nobody in the group will see it any more.
                    </ConfirmAction>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canAdd && (
        <form onSubmit={(event) => event.preventDefault()} className="max-w-[35rem]">
          <h3 className="mb-2 font-medium">Add a pin</h3>
          <p className="mb-3 text-sm text-muted">Everybody in the group sees it, with your name, for 24 hours.</p>
          <ErrorNotice error={add.error} messages={{ NETWORK: UNCLEAR, UNAVAILABLE: UNCLEAR, DEADLINE_EXCEEDED: UNCLEAR, RESOURCE_EXHAUSTED: "You have 20 pins, which is the most. Delete one first." }} />
          {added && <Notice>Your pin was added.</Notice>}
          <Field ref={label} name="label" label="Label (optional)" maxLength={100} autoComplete="off" />
          <div className="flex flex-wrap gap-3">
            <Button disabled={add.pending} onClick={() => pin()}>{add.pending ? "Adding…" : "Pin where I am"}</Button>
            {middle && <Button variant="secondary" disabled={add.pending} onClick={() => pin(middle())}>Pin the middle of the map</Button>}
          </div>
        </form>
      )}
    </>
  );
}
