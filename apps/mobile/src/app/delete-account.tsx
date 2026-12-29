import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api, signOut } from "@/auth";
import { deleteAccount, isConfirmed, WORD } from "@/auth/deletion";
import { Screen } from "@/expenses/parts";
import { sharing } from "@/location";
import { Field } from "@/ui/forms";
import { Button, Card, ErrorNote, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

const Points = ({ of }: { of: string[] }) => <View style={{ gap: 6 }}>{of.map((text) => <Text key={text}>{`•  ${text}`}</Text>)}</View>;

/** The same words as in the web app. Identity ends access at once, and every service erases its part. */
export default function DeleteAccount() {
  const router = useRouter();
  const [word, setWord] = useState("");
  const [problem, setProblem] = useState<string>();
  const remove = useAction(async (_: null, key) => {
    // The phone must not go on measuring. The server ends the sharing with the account, so a failure here is no reason to stop.
    await sharing.stopAll().catch(() => false);
    await deleteAccount(api, key, signOut);
  });
  function submit() {
    setProblem(isConfirmed(word) ? undefined : `Type ${WORD} in capital letters.`);
    if (isConfirmed(word)) void remove.run(null);
  }
  return (
    <Screen>
      <Text>You lose access at once and cannot undo this. We erase your data within 30 days.</Text>
      <Card>
        <Text kind="heading">What is deleted</Text>
        <Points of={[
          "Your name, date of birth, email addresses and phone numbers", "All photos you shared, in every group", "The text of all your messages", "Your locations and pins",
          "Your answers to events, your notifications and your part in past calls",
          "Your memberships. A group you own goes to its longest-standing member who can own it. If there is none, it closes.",
        ]} />
      </Card>
      <Card>
        <Text kind="heading">What stays, without your name</Text>
        <Points of={["Expenses and debts, with amounts and dates, because they concern other people too. Your descriptions are removed.", "Events you planned"]} />
        <Text kind="extra">Payments that nobody has confirmed yet are cancelled. You can settle your debts first.</Text>
        <Button kind="ordinary" label="See your debts" isDisabled={remove.isPending} onPress={() => router.push("/debts")} />
      </Card>
      <Card>
        <Text kind="heading">Confirm</Text>
        <Field label={`Type ${WORD} to confirm`} value={word} onChangeText={setWord} error={problem} editable={!remove.isPending} autoCapitalize="characters" autoCorrect={false} autoComplete="off" />
        <ErrorNote error={remove.error} />
        <Button kind="danger" label="Delete my account" busyLabel="Deleting" isBusy={remove.isPending} onPress={submit} />
      </Card>
    </Screen>
  );
}
