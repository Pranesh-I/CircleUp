import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api } from "@/auth";
import { Choice, Field, Screen } from "@/expenses/parts";
import { type Category, DETAILS_LENGTH, isSubject, REASONS, type Reported, sendReport } from "@/groups/report";
import { Button, Card, ErrorNote, Note, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

/** Tells the administrators about a member, a photo, an event or the group. */
export default function Report() {
  const { groupId, subject, subjectId, title } = useLocalSearchParams<{ groupId: string; subject?: string; subjectId?: string; title?: string }>();
  const router = useRouter();
  const [category, setCategory] = useState<Category>();
  const [details, setDetails] = useState("");
  const [problem, setProblem] = useState<string>();
  const [isSent, setSent] = useState(false);
  const send = useAction(({ category: reason, details: text, ...reported }: Reported & { category: Category; details: string }, key) => sendReport(api, reported, reason, text, key));
  const close = () => (router.canGoBack() ? router.back() : router.replace({ pathname: "/groups/[groupId]", params: { groupId } }));
  if (!isSubject(subject) || !subjectId) return <Screen title="Report"><Note tone="danger">We do not know what to report. Go back and try again.</Note></Screen>;
  if (isSent) return <Screen title="Report"><Note>Your report was sent. Thank you.</Note><Button label="Close" onPress={close} /></Screen>;
  const submit = () => {
    setProblem(category ? undefined : "Choose a reason.");
    if (category) void send.run({ subject, subjectId, groupId, category, details }, () => setSent(true));
  };
  return (
    <Screen title="Report">
      <Text kind="title">{title || "Report"}</Text>
      <Text>Administrators look at it and see that it came from you. The group does not see it.</Text>
      <Card>
        <View accessibilityRole="radiogroup" accessibilityLabel="Reason">
          <Text kind="heading">Reason</Text>
          {REASONS.map(([value, label]) => <Choice key={value} isOne label={label} isChosen={category === value} onPress={() => { setCategory(value); setProblem(undefined); }} />)}
          {problem && <Text tone="danger" accessibilityLiveRegion="polite">{problem}</Text>}
        </View>
        <Field label="What happened? (optional)" multiline maxLength={DETAILS_LENGTH} value={details} editable={!send.isPending} onChangeText={setDetails} />
        <ErrorNote error={send.error} messages={{ CONFLICT: "Your earlier report was closed at the same moment. Send it again." }} />
        <Button label="Send report" busyLabel="Sending" isBusy={send.isPending} onPress={submit} />
        <Button kind="ordinary" label="Cancel" isDisabled={send.isPending} onPress={close} />
      </Card>
    </Screen>
  );
}
