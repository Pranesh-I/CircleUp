import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { CURRENCIES } from "@/lib/money";
import { Button, ErrorNote, Note, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { CURRENCY_NAMES } from "./currency-names";
import { describeRest, type Draft, METHODS, type Person, type Problems, readDraft, startDraft } from "./draft";
import { Choice, Field, Select, WallField } from "./parts";

const currencyOptions = CURRENCIES.map((code) => ({ value: code, label: `${code} – ${CURRENCY_NAMES[code] ?? code}` }));
/** Today on this phone's clock. */
const today = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** Add an expense, or change this one. Its props must stay the same while it is open: see useFormData. */
export function ExpenseForm({ groupId, me, people, currency, expense, onStartAgain, isStarting }: {
  groupId: string; me: string; people: Person[];
  /** "" before the first expense, which decides the group's currency. */
  currency: string;
  expense?: Schemas["Expense"]; onStartAgain: () => void; isStarting: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => startDraft(me, people, currency || "INR", expense));
  const [problems, setProblems] = useState<Problems>({});
  const [isSaved, setSaved] = useState(false);
  const change = (part: Partial<Draft>) => setDraft((before) => ({ ...before, ...part }));

  const save = useAction(async (body: Schemas["CreateExpenseBody"] & Schemas["UpdateExpenseBody"], key) => (expense
    ? unwrap(api.PUT("/v1/groups/{groupId}/expenses/{expenseId}", { params: { path: { groupId, expenseId: expense.expenseId }, header: withKey(key) }, body }))
    : unwrap(api.POST("/v1/groups/{groupId}/expenses", { params: { path: { groupId }, header: withKey(key) }, body }))));
  const submit = () => {
    const read = readDraft(draft, people, expense);
    setProblems("problems" in read ? read.problems : {});
    if ("problems" in read) return;
    void save.run(expense ? { ...read.body, expectedVersion: expense.version } : { ...read.body, currencyCode: draft.currency }, ({ expense: result }) => {
      setSaved(true); // Stays busy while the next page opens, so that a second press adds nothing.
      if (expense && router.canGoBack()) router.back();
      else if (result) router.replace({ pathname: "/groups/[groupId]/expenses/[expenseId]", params: { groupId, expenseId: result.expenseId } });
      else router.replace({ pathname: "/groups/[groupId]/expenses", params: { groupId } });
    });
  };

  const { method } = draft;
  const isExact = method === "SPLIT_METHOD_EXACT";
  const texts = isExact ? "amounts" : "percentages";
  const rest = describeRest(draft, people);
  const reason = (save.error as { reason?: string } | undefined)?.reason;
  return (
    <>
      <Field label="What was it for?" maxLength={200} value={draft.description} onChangeText={(description) => change({ description })} error={problems.description} />
      {!currency && (
        <Select
          label="Currency" hint="This group will keep all its expenses in this currency. It cannot be changed later." options={currencyOptions}
          value={draft.currency} onChange={(chosen) => change({ currency: chosen })}
        />
      )}
      <Field label={`Amount in ${draft.currency}`} keyboardType="decimal-pad" value={draft.amount} onChangeText={(amount) => change({ amount })} error={problems.amount} />
      <Select label="Who paid?" options={people.map((p) => ({ value: p.accountId, label: p.name }))} value={draft.payer} onChange={(payer) => change({ payer })} />
      <WallField mode="date" label="Date" empty="Today" initial={today()} value={draft.day} onChange={(day) => change({ day })} />

      <View accessibilityRole="radiogroup" accessibilityLabel="How is it divided?">
        <Text kind="label">How is it divided?</Text>
        {METHODS.map(([value, label]) => <Choice key={value} isOne label={label} isChosen={method === value} onPress={() => { change({ method: value }); setProblems({}); }} />)}
      </View>

      {method === "SPLIT_METHOD_EQUAL" ? (
        <View>
          <Text kind="label">Who takes part?</Text>
          <Text kind="extra">What cannot be divided evenly goes to some people, one smallest unit each.</Text>
          {people.map(({ accountId, name }) => {
            const isIn = draft.included.includes(accountId);
            return <Choice key={accountId} label={name} isChosen={isIn} onPress={() => change({ included: isIn ? draft.included.filter((id) => id !== accountId) : [...draft.included, accountId] })} />;
          })}
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <Text kind="label">{isExact ? `Share of each person in ${draft.currency}` : "Percentage of each person"}</Text>
          <Text kind="extra">Leave a person empty who does not take part.</Text>
          {people.map(({ accountId, name }) => (
            <Field key={accountId} label={name} keyboardType="decimal-pad" value={draft[texts][accountId] ?? ""} onChangeText={(text) => change({ [texts]: { ...draft[texts], [accountId]: text } })} />
          ))}
          {rest && <Text kind="extra" accessibilityLiveRegion="polite">{rest}</Text>}
        </View>
      )}
      {problems.shares && <Text tone="danger" accessibilityLiveRegion="polite">{problems.shares}</Text>}

      {(problems.description || problems.amount) && <Note tone="danger">Nothing was saved. Look at the fields marked above.</Note>}
      <ErrorNote
        error={save.error}
        messages={{
          STALE_VERSION: "Somebody changed this expense in the meantime. Nothing was saved. Open the current version and enter your change again.",
          CURRENCY_MISMATCH: "Somebody has just added the first expense in another currency. Nothing was saved. Start again to continue with that one.",
          FAILED_PRECONDITION: "This expense can no longer be changed. It was voided, or somebody in it has left the group.",
        }}
      />
      {(reason === "STALE_VERSION" || reason === "CURRENCY_MISMATCH") && (
        <Button kind="ordinary" label={expense ? "Open the current version" : "Start again"} busyLabel="Loading" isBusy={isStarting} onPress={onStartAgain} />
      )}
      <Button label={expense ? "Save changes" : "Add expense"} busyLabel="Saving" isBusy={save.isPending || isSaved} onPress={submit} />
    </>
  );
}
