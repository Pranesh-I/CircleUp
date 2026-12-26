"use client";

import { type FormEvent, type ReactNode, type Ref, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CheckMark } from "./check-mark";
import { ErrorNotice } from "./error-notice";
import { Button, SelectField, TextAreaField } from "./ui";
import { useAction } from "./use-action";

type Subject = "ACCOUNT" | "GROUP" | "PHOTO" | "EVENT";
interface Reported { subject: Subject; subjectId: string; groupId: string }

const REASONS: [Schemas["ReportCategory"], string][] = [
  ["REPORT_CATEGORY_HARASSMENT", "Harassment"], ["REPORT_CATEGORY_INAPPROPRIATE_CONTENT", "Inappropriate content"], ["REPORT_CATEGORY_SPAM", "Spam"],
  ["REPORT_CATEGORY_SAFETY", "Somebody may be in danger"], ["REPORT_CATEGORY_OTHER", "Something else"],
];
/** What Group accepts. */
const DETAILS_LENGTH = 2000;

/** Tells the administrators about a member, a photo, an event or the group. */
export function ReportButton({ title, accessibleLabel, trigger, ask, ...reported }: Reported & {
  /** The heading of the question: "Report Ravi". */
  title: string;
  /** When there is more than one Report button on the page. */
  accessibleLabel?: string;
  /** As in ConfirmAction: something else opens it, for example a menu. */
  trigger?: ReactNode;
  ask?: Ref<() => void>;
}) {
  const [isOpen, setOpen] = useState(false);
  useImperativeHandle(ask, () => () => setOpen(true), []);
  return (
    <>
      {trigger ?? <Button variant="secondary" aria-label={accessibleLabel} aria-haspopup="dialog" onClick={() => setOpen(true)}>Report</Button>}
      {isOpen && <ReportDialog title={title} reported={reported} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportDialog({ title, reported: { subject, subjectId, groupId }, onClose }: { title: string; reported: Reported; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [isSent, setSent] = useState(false);
  const { run, pending, error } = useAction((api, body: Schemas["CreateReportBody"], key) => unwrap(api.POST("/v1/reports", { params: { header: withKey(key) }, body })));
  useEffect(() => { dialog.current?.showModal(); }, []);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run({
      subject: `REPORT_SUBJECT_${subject}`, subjectId, groupId, category: form.get("category") as Schemas["ReportCategory"], details: String(form.get("details")).trim(),
    }, () => setSent(true));
  }

  return (
    <dialog
      ref={dialog} aria-labelledby={id} onClose={onClose} onCancel={(event) => { if (pending) event.preventDefault(); }}
      className="dialog m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg border border-line bg-surface p-5 text-ink backdrop:bg-black/50"
    >
      <h2 id={id} className="mb-3 text-lg font-bold break-words">{title}</h2>
      {isSent ? (
        <>
          <p role="status" className="mb-5 flex items-center gap-3"><CheckMark />Your report was sent. Thank you.</p>
          <Button autoFocus onClick={() => dialog.current?.close()}>Close</Button>
        </>
      ) : (
        <form onSubmit={send}>
          <p className="mb-4 text-muted">Administrators look at it and see that it came from you. The group does not see it.</p>
          <SelectField id={`${id}-category`} name="category" label="Reason" required defaultValue="">
            <option value="" disabled>Choose a reason</option>
            {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <TextAreaField id={`${id}-details`} name="details" label="What happened? (optional)" rows={4} maxLength={DETAILS_LENGTH} />
          <ErrorNotice error={error} messages={{ CONFLICT: "Your earlier report was closed at the same moment. Send it again." }} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send report"}</Button>
            <Button variant="secondary" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
