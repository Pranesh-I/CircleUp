"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useIsReady } from "@/components/button";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import { Time } from "@/components/time";
import { toast } from "@/components/toasts";
import { Badge, Button, ButtonLink } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { countVotes } from "@/lib/format";

const CLOSED = { FAILED_PRECONDITION: "This poll was closed in the meantime. Reload the page to see the result." };

/** One question. A press on an option votes, and a press on the chosen one takes the vote back. */
export function PollCard({ poll: loaded, creator, canVote, canManage }: { poll: Schemas["Poll"]; creator: string; canVote: boolean; canManage: boolean }) {
  const router = useRouter();
  const isReady = useIsReady();
  const titleId = useId();
  /** The answer to the last vote, until the page is read again. */
  const [last, setLast] = useState<{ after: Schemas["Poll"]; poll: Schemas["Poll"] }>();
  const poll = last?.after === loaded ? last.poll : loaded;
  const path = { groupId: poll.groupId, pollId: poll.pollId };
  const { run, pending, error } = useAction((api, optionId: string, key) => unwrap(
    api.PUT("/v1/groups/{groupId}/polls/{pollId}/vote", { params: { path, header: withKey(key) }, body: { optionId } }),
  ));
  const total = poll.options.reduce((sum, { votes }) => sum + votes, 0);
  const events = `/groups/${encodeURIComponent(poll.groupId)}/events`;
  const winners = poll.options.filter(({ optionId }) => poll.leadingOptionIds.includes(optionId));
  return (
    <section aria-labelledby={titleId} className="card mb-6 rounded-lg border border-line bg-surface p-4 lg:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-bold break-words">{poll.question}</h2>
          <p className="text-sm break-words text-muted">Asked by {creator}, <Time at={poll.createTime} /></p>
        </div>
        {poll.closed && <Badge>Closed</Badge>}
      </div>
      <ErrorNotice error={error} messages={CLOSED} />
      <ul className="mb-3 grid gap-2">
        {poll.options.map(({ optionId, text, votes }) => {
          const isMine = optionId === poll.myOptionId;
          const isLeading = poll.leadingOptionIds.includes(optionId);
          return (
            <li key={optionId}>
              <button
                type="button" aria-pressed={isMine} disabled={!isReady || !canVote || poll.closed || pending} className={`poll-option ${isLeading ? "is-leading" : ""}`}
                onClick={() => void run(isMine ? "" : optionId, ({ poll: now }) => { if (now) setLast({ after: loaded, poll: now }); })}
              >
                <progress aria-hidden="true" className="poll-bar" value={votes} max={total || 1} />
                <span className="poll-mark">{isMine && <Icon name="check" />}</span>
                <span className="min-w-0 flex-1 break-words">{text}</span>
                <span className="text-sm">{countVotes(votes)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mb-3 text-sm text-muted">
        {!poll.closed ? (poll.myOptionId ? "Press your choice again to take your vote back." : canVote && "Press an option to vote.")
          : !winners.length ? "Nobody voted." : winners.length === 1 ? `“${winners[0]!.text}” won.` : `A tie: ${winners.map(({ text }) => `“${text}”`).join(" and ")}.`}
      </p>
      <div className="flex flex-wrap gap-3">
        {poll.eventId && <ButtonLink href={`${events}/${poll.eventId}`} variant="secondary"><Icon name="event" />See the event</ButtonLink>}
        {poll.closed && !poll.eventId && canManage && canVote && winners.map(({ optionId, text }) => (
          <ButtonLink key={optionId} href={`${events}/new?${new URLSearchParams({ poll: poll.pollId, option: optionId })}`}><Icon name="event" />Plan “{text}” as an event</ButtonLink>
        ))}
        {!poll.closed && canManage && (
          <ConfirmAction
            label="Close the poll" accessibleLabel={`Close the poll: ${poll.question}`} variant="secondary" title="Close this poll?" confirm="Close the poll" confirming="Closing…"
            perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/polls/{pollId}/close", { params: { path, header: withKey(key) } }))}
            onDone={() => { toast("The poll is closed."); router.refresh(); }}
          >
            Nobody can vote any more, and it cannot be opened again. Then you can plan the winner as an event.
          </ConfirmAction>
        )}
        {error ? <Button variant="secondary" onClick={() => router.refresh()}>Show the current votes</Button> : null}
      </div>
    </section>
  );
}
