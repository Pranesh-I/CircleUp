import { useState } from "react";
import { View } from "react-native";
import { session, signIn } from "@/auth";
import { OidcError } from "@/auth/oidc";
import { Button, Note, Page, Text } from "@/ui/parts";

const PROBLEMS = {
  denied: "The sign-in was cancelled.",
  rejected: "The sign-in did not work. Try again.",
  unavailable: "We could not reach the sign-in service. Check your connection and try again.",
};

export default function SignIn() {
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<keyof typeof PROBLEMS>();
  async function start() {
    setBusy(true);
    setProblem(undefined);
    try {
      await signIn();
    } catch (error) {
      setProblem(error instanceof OidcError ? error.kind : "rejected");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page>
      <View style={{ paddingTop: 72, gap: 12 }}>
        <Text kind="title">CircleUp</Text>
        <Text>Plan, share and talk with your group in one place.</Text>
      </View>
      {session.hasExpired && !problem && <Note>Your session ended. Sign in again to continue.</Note>}
      {problem && <Note tone="danger">{PROBLEMS[problem]}</Note>}
      <Button label="Sign in" busyLabel="Opening the sign-in page" isBusy={isBusy} onPress={() => void start()} />
      <Text kind="extra">The sign-in page opens in your browser. CircleUp never sees your password.</Text>
    </Page>
  );
}
