"use client";

import { useRouter } from "next/navigation";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { useOutcome } from "@/components/outcome";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

const CLOSING = [
  { status: "RESOLVED", label: "Resolve", title: "Resolve this report?", confirming: "Resolving", done: "The report was resolved.", about: "Resolve it when the report was right and you have dealt with it." },
  { status: "DISMISSED", label: "Dismiss", title: "Dismiss this report?", confirming: "Dismissing", done: "The report was dismissed.", about: "Dismiss it when there is nothing to do." },
] as const;

export function Decision({ reportId, status, isPhoto }: { reportId: string; status: Schemas["ReportStatus"]; isPhoto: boolean }) {
  const router = useRouter();
  const say = useOutcome();
  const { run, pending, error } = useAction((api, id: string, key) => unwrap(api.POST("/v1/admin/reports/{reportId}/review", { params: { path: { reportId: id }, header: withKey(key) } })));
  return (
    <>
      <ErrorNotice error={error} />
      <div className="flex flex-wrap gap-3">
        {status === "REPORT_STATUS_OPEN" && (
          <Button
            disabled={pending} isWorking={pending}
            onClick={() => void run(reportId, () => say("The report is now in review."), (failure) => { if (failure instanceof ApiError && !failure.isAmbiguous && failure.status !== 401) router.refresh(); })}
          >{pending ? "Starting" : "Start the review"}</Button>
        )}
        {CLOSING.map((closing) => (
          <ConfirmAction
            key={closing.status} label={closing.label} variant="secondary" title={closing.title} confirm={`${closing.label} now`} confirming={closing.confirming}
            reason="What you decided, and why" reasonHint="Kept with the report and written to the audit log."
            perform={(api, key, resolution) => unwrap(api.POST("/v1/admin/reports/{reportId}/resolve", { params: { path: { reportId }, header: withKey(key) }, body: { status: `REPORT_STATUS_${closing.status}`, resolution } }))}
            onDone={() => say(closing.done)}
          >
            <p>{closing.about}</p>
            <p><strong className="font-medium">A closed report cannot be opened again.</strong>{isPhoto && " Its photo stays, unless you delete it first. Afterwards you cannot look at it or delete it here."}</p>
          </ConfirmAction>
        ))}
      </div>
    </>
  );
}
