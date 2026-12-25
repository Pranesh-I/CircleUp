"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ErrorNotice } from "@/components/error-notice";
import { useSharing } from "@/components/sharing";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { currentPosition } from "@/lib/device-position";

type Duration = NonNullable<Schemas["StartSharingBody"]["duration"]>;
const DURATIONS: [Duration, string][] = [["SHARING_DURATION_FIFTEEN_MINUTES", "15 minutes"], ["SHARING_DURATION_ONE_HOUR", "1 hour"], ["SHARING_DURATION_FOUR_HOURS", "4 hours"]];

export function ShareForm({ groupId, groupName }: { groupId: string; groupName: string }) {
  const router = useRouter();
  const { sharing, begin } = useSharing();
  const [invalid, setInvalid] = useState(false);
  const start = useAction(async (api, duration: Duration, key) => {
    const position = await currentPosition(); // Without it, there is nothing to share.
    const { session } = await unwrap(api.POST("/v1/groups/{groupId}/location/sessions", { params: { path: { groupId }, header: withKey(key) }, body: { duration, consent: true } }));
    return { session, position };
  });
  if (sharing.some((one) => one.groupId === groupId)) return <p className="text-muted">You are sharing with this group. You can stop at the top of every page.</p>;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const hasConsent = form.get("consent") === "on";
    setInvalid(!hasConsent);
    if (!hasConsent) return (event.currentTarget.elements.namedItem("consent") as HTMLInputElement).focus();
    void start.run(form.get("duration") as Duration, ({ session, position }) => {
      if (session) begin({ sessionId: session.sessionId, groupId, groupName, expireTime: session.expireTime ?? "" }, position);
    }, (error) => { if (error instanceof ApiError && error.isAmbiguous) router.refresh(); }); // It may have started.
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-[35rem]">
      <ErrorNotice error={start.error} />
      <fieldset className="mb-3">
        <legend className="mb-1 font-medium">For how long?</legend>
        <div className="flex flex-wrap gap-x-5">
          {DURATIONS.map(([value, label], i) => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="duration" value={value} defaultChecked={i === 0} className="size-5 accent-accent" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mb-1 flex min-h-11 items-center gap-3">
        <input type="checkbox" name="consent" aria-invalid={invalid || undefined} aria-describedby={invalid ? "consent-hint consent-error" : "consent-hint"} className="size-5 shrink-0 accent-accent" />
        <span className="min-w-0 break-words">Show my location to everybody in {groupName}</span>
      </label>
      <p id="consent-hint" className="mb-3 text-sm text-muted">
        It is sent only while CircleUp is open on this device. If you close it, your last position stays visible until the time is up or you stop.
      </p>
      {invalid && <p id="consent-error" role="alert" className="mb-3 text-sm text-danger">Agree first, so that nobody shares by mistake.</p>}
      <Button type="submit" disabled={start.pending}>{start.pending ? "Finding your location…" : "Start sharing"}</Button>
    </form>
  );
}
