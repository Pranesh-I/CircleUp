import { useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { absolute, currencyDigits, formatMoney, toDecimal } from "@/lib/money";
import { glide, Odometer } from "@/ui/motion";
import { Button, Empty, ErrorNote, Face, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { display, useColours } from "@/ui/theme";
import { toast } from "@/ui/toasts";
import { canRemind, type Debt, describeDebt, describeProposal, type GroupDebts, type Proposal, readPayment } from "./debts";
import { isRefusal } from "./pages";
import { ConfirmAction, Field } from "./parts";

/** One's own direct debts, by group. Only these can be settled, and only by the two people concerned. */
export function DebtList({ groups, empty, reload }: { groups: GroupDebts[]; empty: string; reload: () => Promise<void> }) {
  const finish = (text: string) => {
    toast(text); // A settled debt disappears, and what was done must still be said.
    void reload().finally(glide);
  };
  const shown = groups.filter((group) => group.debts.length);
  return (
    <>
      {shown.length === 0 && <Empty icon="check">{empty}</Empty>}
      {shown.map(({ groupId, title, debts }) => (
        <View key={groupId} style={{ gap: 16 }}>
          {title ? <Text kind="heading">{title}</Text> : null}
          {debts.map((debt) => <DebtItem key={debt.accountId} debt={debt} onDone={finish} onRefused={() => void reload()} />)}
        </View>
      ))}
    </>
  );
}

interface Handlers { onDone: (message: string) => void; onRefused: () => void }

function DebtItem({ debt, onDone, onRefused }: { debt: Debt } & Handlers) {
  const [isRecording, setRecording] = useState(false);
  const canRecord = debt.availableMinor > 0n;
  const colours = useColours();
  const remind = useAction((_: string, key) => unwrap(
    api.POST("/v1/groups/{groupId}/debts/{debtorAccountId}/remind", { params: { path: { groupId: debt.groupId, debtorAccountId: debt.accountId }, header: withKey(key) } }),
  ).catch((error: unknown) => {
    if (isRefusal(error)) onRefused();
    throw error;
  }));
  return (
    <View style={{ gap: 12 }}>
      <Row
        title={debt.name} extra={debt.netMinor === 0n ? describeDebt(debt) : debt.netMinor < 0n ? "You owe" : "Owes you"} face={<Face accountId={debt.accountId} name={debt.name} isColoured />}
        end={debt.netMinor !== 0n && <Odometer style={{ fontFamily: display, fontSize: 22, lineHeight: 30, fontWeight: "800", color: debt.netMinor < 0n ? colours.danger : colours.ink }}>{formatMoney(absolute(debt.netMinor), debt.currency)}</Odometer>}
      />
      {debt.proposals.map((proposal) => <ProposalItem key={proposal.settlementId} debt={debt} proposal={proposal} onDone={onDone} onRefused={onRefused} />)}
      <ErrorNote error={remind.error} messages={{ REMINDED_ALREADY: "You have reminded them already. You can once a day.", FAILED_PRECONDITION: "They owe you nothing any more, their payment waits for your answer, or you are no longer in this group together." }} />
      {canRemind(debt) && !isRecording && (debt.nextReminderTime ? <Text kind="extra">{`Reminded. You can again from ${formatTime(debt.nextReminderTime)}.`}</Text> : (
        <Button
          kind="ordinary" icon="bell" label={`Remind ${debt.name}`} busyLabel="Reminding" isBusy={remind.isPending}
          onPress={() => void remind.run(String(debt.netMinor), () => onDone(`A friendly reminder is on its way to ${debt.name}.`))}
        />
      ))}
      {canRecord && !isRecording && <Button kind="ordinary" label={`Record a payment with ${debt.name}`} onPress={() => setRecording(true)} />}
      {/* If the debt turns round in the meantime, the form begins again: it would record the opposite of what was typed. */}
      {isRecording && (
        <RecordPayment
          key={String(debt.netMinor < 0n)} debt={debt} onCancel={() => setRecording(false)} onRefused={onRefused}
          onDone={(message) => { setRecording(false); onDone(message); }}
        />
      )}
    </View>
  );
}

function RecordPayment({ debt, onCancel, onDone, onRefused }: { debt: Debt; onCancel: () => void } & Handlers) {
  const [text, setText] = useState(() => toDecimal(debt.availableMinor, currencyDigits(debt.currency)));
  const [problem, setProblem] = useState<string>();
  const record = useAction((body: Schemas["ProposeSettlementBody"], key) => unwrap(
    api.POST("/v1/groups/{groupId}/settlements", { params: { path: { groupId: debt.groupId }, header: withKey(key) }, body }),
  ).catch((error: unknown) => {
    if (isRefusal(error)) onRefused();
    throw error;
  }));
  const save = () => {
    const read = readPayment(debt, text);
    setProblem("problem" in read ? read.problem : undefined);
    if ("body" in read) void record.run(read.body, () => onDone(`${debt.name} has to confirm this payment. The debt stays until then.`));
  };
  return (
    <View style={{ gap: 12 }}>
      <Field
        label={`Amount in ${debt.currency}`} keyboardType="decimal-pad" value={text} onChangeText={setText} error={problem} editable={!record.isPending}
        hint={`${debt.netMinor < 0n ? `What you paid ${debt.name}` : `What ${debt.name} paid you`} outside CircleUp. CircleUp moves no money.`}
      />
      <ErrorNote error={record.error} messages={{ FAILED_PRECONDITION: "The debt has changed, or a payment for it already waits for an answer. Check the amount." }} />
      <Button label="Record payment" busyLabel="Recording" isBusy={record.isPending} onPress={save} />
      <Button kind="ordinary" label="Cancel" isDisabled={record.isPending} onPress={onCancel} />
    </View>
  );
}

function ProposalItem({ debt, proposal, onDone, onRefused }: { debt: Debt; proposal: Proposal } & Handlers) {
  const colours = useColours();
  const amount = formatMoney(proposal.amountMinor, debt.currency);
  const what = describeProposal(debt, proposal);
  const params = (key: string) => ({ params: { path: { groupId: debt.groupId, settlementId: proposal.settlementId }, header: withKey(key) } });
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: 10, backgroundColor: colours.tint }}>
      <Text>{`${what}. ${proposal.iProposed ? `Waiting for ${debt.name} to confirm.` : "Is that right?"}`}</Text>
      {proposal.iProposed ? (
        <ConfirmAction
          label={`Withdraw ${amount}`} title="Withdraw this payment?" confirm="Withdraw" confirming="Withdrawing" onRefused={onRefused}
          perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/settlements/{settlementId}/cancel", params(key)))} onDone={() => onDone("The payment was withdrawn.")}
        >
          The debt stays as it is. You can record the payment again.
        </ConfirmAction>
      ) : (
        <>
          <ConfirmAction
            kind="main" label={`Confirm ${amount}`} title={`Confirm ${amount}?`} confirm="Confirm" confirming="Confirming" onRefused={onRefused}
            perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/settlements/{settlementId}/confirm", params(key)))} onDone={() => onDone("The payment was confirmed.")}
            messages={{ FAILED_PRECONDITION: "The debt is now smaller than this payment. Reject it, and record a new one." }}
          >
            {`${what}. The debt becomes smaller by this amount. This cannot be undone.`}
          </ConfirmAction>
          <ConfirmAction
            label={`Reject ${amount}`} title="Reject this payment?" confirm="Reject" confirming="Rejecting" onRefused={onRefused}
            perform={(key) => unwrap(api.POST("/v1/groups/{groupId}/settlements/{settlementId}/reject", params(key)))} onDone={() => onDone("The payment was rejected.")}
          >
            {`The debt stays as it is. ${debt.name} can record the payment again.`}
          </ConfirmAction>
        </>
      )}
    </View>
  );
}
