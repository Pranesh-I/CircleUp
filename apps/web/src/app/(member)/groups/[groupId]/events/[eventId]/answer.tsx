"use client";

import { useRouter } from "next/navigation";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ANSWERS } from "../status";

export function Answer({ groupId, eventId, current }: { groupId: string; eventId: string; current: Schemas["RsvpAnswer"] }) {
  const router = useRouter();
  const { run, pending, error } = useAction((api, answer: Schemas["RsvpAnswer"], key) => unwrap(
    api.PUT("/v1/groups/{groupId}/events/{eventId}/rsvp", { params: { path: { groupId, eventId }, header: withKey(key) }, body: { answer } }),
  ));
  return (
    <div role="group" aria-label="Your answer" className="mb-4">
      <ErrorNotice error={error} />
      <p className="mb-2">Are you coming?</p>
      <div className="flex flex-wrap gap-3">
        {ANSWERS.map(([value, label]) => (
          <Button key={value} variant={value === current ? "primary" : "secondary"} aria-pressed={value === current} disabled={pending} onClick={() => { if (value !== current) void run(value, () => router.refresh()); }}>
            {value === current && <Icon name="check" />}{label}
          </Button>
        ))}
      </div>
    </div>
  );
}
