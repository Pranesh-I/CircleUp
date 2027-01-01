"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { unwrap, withKey } from "@/lib/api/client";
import { currencyDigits, formatMoney, parseDecimal, toDecimal } from "@/lib/money";
import { ConfirmAction } from "./confirm-action";
import { ErrorNotice } from "./error-notice";
import { Face } from "./face";
import { Odometer } from "./moving-text";
import { Time } from "./time";
import { Button, Field, Notice } from "./ui";
import { useAction } from "./use-action";

export interface Proposal { settlementId: string; amountMinor: string; iPay: boolean; iProposed: boolean }
export interface Debt {
  groupId: string; me: string; accountId: string; name: string; currency: string;
  /** Positive when the other person owes me. */
  netMinor: string;
  /** The debt without what is in open proposals already. */
  availableMinor: string;
  /** They were reminded. From then on they can be again. */
  nextReminderTime?: string;
  proposals: Proposal[];
}

/** One's own direct debts. Only these can be settled, and only by the two people concerned. */
export function DebtList({ debts }: { debts: Debt[] }) {
  return (
    <ul className="divide-y divide-line">
      {debts.map((debt) => <DebtItem key={debt.accountId} debt={debt} />)}
    </ul>
  );
}

function DebtItem({ debt }: { debt: Debt }) {
  const router = useRouter();
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState("");
  const net = BigInt(debt.netMinor);
  const amount = formatMoney(net < 0n ? -net : net, debt.currency);

  const remind = useAction((api, _: string, key) => unwrap(
    api.POST("/v1/groups/{groupId}/debts/{debtorAccountId}/remind", { params: { path: { groupId: debt.groupId, debtorAccountId: debt.accountId }, header: withKey(key) } }),
  ));
  const canRemind = net > 0n && debt.availableMinor !== "0";

  function finish(text: string) {
    setRecording(false);
    setMessage(text);
    router.refresh();
  }

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
        <Face name={debt.name} />
        <p className="min-w-0 break-words">
          {net === 0n ? <>You and {debt.name} owe each other nothing.</> : net < 0n ? <>You owe {debt.name} <strong><Odometer>{amount}</Odometer></strong></> : <>{debt.name} owes you <strong><Odometer>{amount}</Odometer></strong></>}
        </p>
        </div>
        {!recording && debt.availableMinor !== "0" && (
          <div className="flex flex-wrap gap-3">
          {canRemind && !debt.nextReminderTime && (
            <Button variant="secondary" aria-label={`Remind ${debt.name}`} disabled={remind.pending} onClick={() => { setMessage(""); void remind.run(debt.netMinor, () => finish(`A friendly reminder is on its way to ${debt.name}.`), () => router.refresh()); }}>{remind.pending ? "Reminding…" : "Remind"}</Button>
          )}
          <Button variant="secondary" aria-label={`Record a payment with ${debt.name}`} onClick={() => { setMessage(""); setRecording(true); }}>Record a payment</Button>
          </div>
        )}
      </div>
      {canRemind && debt.nextReminderTime && <p className="mt-2 text-sm text-muted">Reminded. You can again from <Time at={debt.nextReminderTime} />.</p>}
      <ErrorNotice error={remind.error} messages={{ REMINDED_ALREADY: "You have reminded them already. You can once a day.", FAILED_PRECONDITION: "They owe you nothing any more, their payment waits for your answer, or you are no longer in this group together." }} />
      {message && <div className="mt-3"><Notice>{message}</Notice></div>}
      {recording && <RecordPayment debt={debt} onCancel={() => setRecording(false)} onDone={() => finish(`${debt.name} has to confirm this payment. The debt stays until then.`)} />}
      {debt.proposals.map((proposal) => <ProposalItem key={proposal.settlementId} debt={debt} proposal={proposal} onDone={finish} />)}
    </li>
  );
}

function RecordPayment({ debt, onCancel, onDone }: { debt: Debt; onCancel: () => void; onDone: () => void }) {
  const router = useRouter();
  const [invalid, setInvalid] = useState<string>();
  const digits = currencyDigits(debt.currency);
  const iPay = BigInt(debt.netMinor) < 0n;
  const { run, pending, error } = useAction((api, amountMinor: string, key) => unwrap(
    api.POST("/v1/groups/{groupId}/settlements", {
      params: { path: { groupId: debt.groupId }, header: withKey(key) },
      body: { payerAccountId: iPay ? debt.me : debt.accountId, payeeAccountId: iPay ? debt.accountId : debt.me, amountMinor },
    }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("payment") as HTMLInputElement;
    const amount = parseDecimal(input.value, digits);
    const problem = amount === undefined || amount === 0n ? `Enter an amount such as ${toDecimal(12n * 10n ** BigInt(digits), digits)}, without commas.`
      : amount > BigInt(debt.availableMinor) ? `At most ${formatMoney(debt.availableMinor, debt.currency)} can be recorded now.` : undefined;
    setInvalid(problem);
    if (problem || amount === undefined) {
      input.focus();
      return;
    }
    void run(String(amount), onDone, () => router.refresh());
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 max-w-[35rem]">
      <ErrorNotice error={error} messages={{ FAILED_PRECONDITION: "The debt has changed, or a payment for it already waits for an answer. Check the amount." }} />
      <Field
        id={`payment-${debt.accountId}`} name="payment" label={`Amount in ${debt.currency}`} inputMode="decimal" autoComplete="off" autoFocus error={invalid}
        hint={`${iPay ? `What you paid ${debt.name}` : `What ${debt.name} paid you`} outside CircleUp. CircleUp moves no money.`}
        defaultValue={toDecimal(BigInt(debt.availableMinor), digits)}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Recording…" : "Record payment"}</Button>
        <Button variant="secondary" disabled={pending} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function ProposalItem({ debt, proposal, onDone }: { debt: Debt; proposal: Proposal; onDone: (message: string) => void }) {
  const amount = formatMoney(proposal.amountMinor, debt.currency);
  const what = proposal.iPay ? `You paid ${debt.name} ${amount}` : `${debt.name} paid you ${amount}`;
  const params = (key: string) => ({ params: { path: { groupId: debt.groupId, settlementId: proposal.settlementId }, header: withKey(key) } });
  return (
    <div className="mt-3 rounded-md bg-tint px-4 py-3">
      <p className="mb-3 break-words">{what}. {proposal.iProposed ? `Waiting for ${debt.name} to confirm.` : "Is that right?"}</p>
      <div className="flex flex-wrap gap-3">
        {proposal.iProposed ? (
          <ConfirmAction
            label="Withdraw" accessibleLabel={`Withdraw: ${what}`} title="Withdraw this payment?" confirm="Withdraw" confirming="Withdrawing…"
            perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/settlements/{settlementId}/cancel", params(key)))}
            onDone={() => onDone("The payment was withdrawn.")}
          >
            The debt stays as it is. You can record the payment again.
          </ConfirmAction>
        ) : (
          <>
            <ConfirmAction
              label="Confirm" accessibleLabel={`Confirm: ${what}`} variant="primary" title={`Confirm ${amount}?`} confirm="Confirm" confirming="Confirming…"
              perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/settlements/{settlementId}/confirm", params(key)))}
              onDone={() => onDone("The payment was confirmed.")}
              messages={{ FAILED_PRECONDITION: "The debt is now smaller than this payment. Reject it, and record a new one." }}
            >
              {what}. The debt becomes smaller by this amount. This cannot be undone.
            </ConfirmAction>
            <ConfirmAction
              label="Reject" accessibleLabel={`Reject: ${what}`} title="Reject this payment?" confirm="Reject" confirming="Rejecting…"
              perform={(api, key) => unwrap(api.POST("/v1/groups/{groupId}/settlements/{settlementId}/reject", params(key)))}
              onDone={() => onDone("The payment was rejected.")}
            >
              The debt stays as it is. {debt.name} can record the payment again.
            </ConfirmAction>
          </>
        )}
      </div>
    </div>
  );
}
