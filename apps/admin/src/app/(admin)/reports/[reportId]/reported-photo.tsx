"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import Link from "@/components/link";
import { useOutcome } from "@/components/outcome";
import { Button, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatTime } from "@/lib/format";

const GONE = { NOT_FOUND: "The photo is not there any more. Somebody has deleted it." };

/** Only on request, because each look is written to the audit log. So a link that no longer works is never replaced without asking. */
export function ReportedPhoto({ reportId, canShow }: { reportId: string; canShow: boolean }) {
  const router = useRouter();
  const say = useOutcome();
  const [shown, setShown] = useState<{ photo: Schemas["Photo"]; url: string }>();
  const [hasFailed, setHasFailed] = useState(false);
  const [isDeleted, setIsDeleted] = useState(false);
  const { run, pending, error } = useAction((api, id: string, key) => unwrap(api.POST("/v1/admin/reports/{reportId}/photo/view", { params: { path: { reportId: id }, header: withKey(key) } })).then(({ photo, download }) => {
    if (!photo || !download) throw new Error("the API returned no link");
    return { photo, url: download.url };
  }));

  function show() {
    setHasFailed(false);
    void run(reportId, setShown, (failure) => { if (failure instanceof ApiError && !failure.isAmbiguous && failure.status !== 401) router.refresh(); });
  }

  if (isDeleted) return <p>The photo was deleted.</p>;
  return (
    <>
      <p id="photo-note" className="mb-3 max-w-prose">
        {canShow ? "Looking at the photo is written to the audit log, with your name and the time. This happens each time you press the button." : "The photo cannot be shown, because this app does not know the address of the photo storage. You can still delete it."}
      </p>
      <ErrorNotice error={error} messages={GONE} />
      {hasFailed && <Notice tone="danger">The photo could not be loaded. Its link works for one minute at most. You can look again, which is written to the audit log once more.</Notice>}
      {shown && (
        <figure className="mb-4">
          {/* Not next/image: its optimizer would fetch and cache a private photo on the server. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.url} alt="The reported photo" width={shown.photo.width} height={shown.photo.height} referrerPolicy="no-referrer" onError={() => { setShown(undefined); setHasFailed(true); }} className="arrives h-auto max-h-[65dvh] w-auto max-w-full rounded-md border border-line" />
          <figcaption className="mt-2 max-w-prose break-words">
            {shown.photo.caption && <span className="block">{shown.photo.caption}</span>}
            <span className="block text-muted">Uploaded on {formatTime(shown.photo.createTime)}</span>
            <Link href={`/accounts/${shown.photo.uploaderAccountId}`} className="inline-flex min-h-11 items-center text-accent underline">Account of the person who uploaded it</Link>
          </figcaption>
        </figure>
      )}
      <div className="flex flex-wrap gap-3">
        {canShow && (shown
          ? <Button key="button" variant="secondary" onClick={() => setShown(undefined)}>Hide the photo</Button>
          : <Button key="button" variant="secondary" aria-describedby="photo-note" disabled={pending} isWorking={pending} onClick={show}>{pending ? "Loading" : "Look at the photo"}</Button>)}
        <ConfirmAction
          isFinal label="Delete the photo" title="Delete this photo?" reason="Reason" confirm="Delete now" confirming="Deleting" messages={GONE}
          perform={(api, key, reason) => unwrap(api.POST("/v1/admin/reports/{reportId}/photo/delete", { params: { path: { reportId }, header: withKey(key) }, body: { reason } }))}
          onDone={() => { setShown(undefined); setIsDeleted(true); say("The photo was deleted. The report is still open: resolve it when you are done."); }}
        >
          <p>It disappears for everybody in the group and cannot be brought back. The report stays open.</p>
        </ConfirmAction>
      </div>
    </>
  );
}
