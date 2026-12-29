"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, type Ref, useId, useImperativeHandle, useRef, useState } from "react";
import type { ApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { leave } from "@/lib/motion";
import { ErrorNotice } from "./error-notice";
import { HoldButton } from "./hold-button";
import { Button, Field, type Variant } from "./ui";
import { useAction } from "./use-action";

const LONGEST_REASON = 500;

/** A button for something that has consequences. It asks first, in a dialog that says what will happen, and for a reason where the API needs one. */
export function ConfirmAction({ label, accessibleLabel, variant = "danger", confirmVariant = variant === "danger" ? "danger" : "primary", title, children, confirm, confirming, dismiss = "Cancel", reason: reasonLabel, reasonHint, version = "", canOpen, perform, onDone, onFailure, messages, isFinal, removes, opener }: {
  label: string;
  /** When the same label appears more than once on the page. */
  accessibleLabel?: string;
  variant?: Variant;
  /** Of the button in the dialog. */
  confirmVariant?: Variant;
  title: string;
  /** The consequences. */
  children: ReactNode;
  confirm: string;
  confirming: string;
  /** The way out, when "Cancel" could be misunderstood. */
  dismiss?: string;
  /** The label of the field for the reason. Without it, there is none. */
  reason?: string;
  reasonHint?: string;
  /** Of what is changed. After a success the button stays disabled until this is another one, so until the page shows the new state. */
  version?: string;
  /** Look at the page once more before asking. */
  canOpen?: () => boolean;
  perform: (api: ApiClient, key: string, reason: string) => Promise<unknown>;
  onDone: () => void;
  /** True when the page itself explains this failure. The dialog then closes. */
  onFailure?: (error: unknown) => boolean;
  /** Better explanations for this action than the general ones, by reason. */
  messages?: Record<string, string>;
  /** It cannot be undone, so the button in the dialog must be held. */
  isFinal?: boolean;
  /** The row that is gone afterwards. */
  removes?: string;
  /** For a menu that opens the dialog. Then there is no button here. */
  opener?: Ref<() => void>;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [reason, setReason] = useState("");
  const [isMissing, setIsMissing] = useState(false);
  const [doneFor, setDoneFor] = useState<string>();
  const done = doneFor === version;
  const { run, pending, error, clear } = useAction((api, text: string, key) => perform(api, key, text));

  function submit() {
    const text = reason.trim();
    setIsMissing(!!reasonLabel && !text);
    if (reasonLabel && !text) return document.getElementById(`${id}-reason`)?.focus();
    void run(text, () => {
      setDoneFor(version);
      setReason("");
      dialog.current?.close();
      if (removes) void leave(dialog.current?.closest(removes)).then(onDone);
      else onDone();
    }, (failure) => {
      if (onFailure?.(failure)) {
        clear();
        dialog.current?.close();
      }
      // A clear refusal usually means that this page is out of date.
      if (failure instanceof ApiError && !failure.isAmbiguous && failure.status !== 401) router.refresh();
    });
  }

  function open() {
    if (done || (canOpen && !canOpen())) return;
    if (!pending) clear();
    dialog.current?.showModal();
  }

  useImperativeHandle(opener, () => open);

  return (
    <>
      {!opener && <Button variant={variant} aria-label={accessibleLabel} aria-haspopup="dialog" disabled={done} onClick={open}>{label}</Button>}
      <dialog
        ref={dialog} aria-labelledby={`${id}-title`} onCancel={(event) => { if (pending) event.preventDefault(); }}
        className="dialog m-auto w-[min(32rem,calc(100%-2rem))] rounded-2xl border border-line bg-surface p-5 text-left font-normal text-ink backdrop:bg-black/50"
      >
        <form onSubmit={(event: FormEvent) => { event.preventDefault(); if (!isFinal) submit(); }} noValidate>
          <h2 id={`${id}-title`} className="mb-3 text-lg font-bold break-words">{title}</h2>
          <div className="mb-5 space-y-2 break-words text-muted">{children}</div>
          {reasonLabel && (
            <Field
              id={`${id}-reason`} name="reason" label={reasonLabel} hint={reasonHint ?? "Written to the audit log."} autoComplete="off" required maxLength={LONGEST_REASON}
              value={reason} onChange={(event) => setReason(event.target.value)} error={isMissing && !reason.trim() ? "Say why, in a few words." : undefined}
            />
          )}
          <ErrorNotice error={error} messages={messages} />
          <div className="flex flex-wrap gap-3">
            {isFinal
              ? <HoldButton disabled={pending || done} isWorking={pending} onHeld={submit}>{pending ? confirming : confirm}</HoldButton>
              : <Button type="submit" variant={confirmVariant} disabled={pending || done} isWorking={pending}>{pending ? confirming : confirm}</Button>}
            <Button variant="secondary" disabled={pending} onClick={() => dialog.current?.close()}>{dismiss}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
