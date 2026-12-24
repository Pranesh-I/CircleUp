"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useId, useRef, useState } from "react";
import type { ApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { ErrorNotice } from "./error-notice";
import { Button, type Variant } from "./ui";
import { useAction } from "./use-action";

/** A button for something that cannot simply be undone. It asks first, in a dialog that says what will happen. */
export function ConfirmAction({ label, accessibleLabel, variant = "danger", title, children, confirm, confirming, dismiss = "Cancel", perform, onDone, messages }: {
  label: string;
  /** When the same label appears more than once on the page. */
  accessibleLabel?: string;
  variant?: Variant;
  title: string;
  /** The consequences. */
  children: ReactNode;
  confirm: string;
  confirming: string;
  /** The way out, when "Cancel" could be misunderstood. */
  dismiss?: string;
  perform: (api: ApiClient, key: string) => Promise<unknown>;
  onDone: () => void;
  /** Better explanations for this action than the general ones, by reason. */
  messages?: Record<string, string>;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [done, setDone] = useState(false);
  const { run, pending, error } = useAction((api, _: null, key) => perform(api, key));

  function start() {
    void run(null, () => {
      setDone(true); // Stays disabled until the page shows the new state.
      dialog.current?.close();
      onDone();
    }, (failure) => {
      // A clear refusal usually means that this page is out of date.
      if (failure instanceof ApiError && !failure.isAmbiguous && failure.status !== 401) router.refresh();
    });
  }

  return (
    <>
      <Button variant={variant} aria-label={accessibleLabel} aria-haspopup="dialog" disabled={done} onClick={() => dialog.current?.showModal()}>{label}</Button>
      <dialog
        ref={dialog} aria-labelledby={titleId} onCancel={(event) => { if (pending) event.preventDefault(); }}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg border border-line bg-surface p-5 text-ink backdrop:bg-black/50"
      >
        <h2 id={titleId} className="mb-3 text-lg font-semibold break-words">{title}</h2>
        <div className="mb-5 break-words text-muted">{children}</div>
        <ErrorNotice error={error} messages={messages} />
        <div className="flex flex-wrap gap-3">
          <Button variant={variant === "danger" ? "danger" : "primary"} disabled={pending || done} onClick={start}>{pending ? confirming : confirm}</Button>
          <Button variant="secondary" disabled={pending} onClick={() => dialog.current?.close()}>{dismiss}</Button>
        </div>
      </dialog>
    </>
  );
}
