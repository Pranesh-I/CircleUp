import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { session, signIn } from "@/auth";
import { wasDeleted } from "@/auth/deletion";
import { OidcError } from "@/auth/oidc";
import { Button, Card, Note, Text } from "@/ui/parts";
import { EDGE } from "@/ui/theme";
import { Wallpaper } from "@/ui/wallpaper";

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
    <SafeAreaView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <Wallpaper name="campfire" />
      <View style={{ flex: 1, justifyContent: "center", padding: EDGE }}>
        <Card>
          <View>
            <Text kind="title" style={{ fontSize: 38, lineHeight: 46 }}>CircleUp</Text>
            <Text>Plan, share and talk with your group in one place.</Text>
          </View>
          {wasDeleted() && !problem && <Note>Your account is deleted and you are signed out. We erase the rest of your data within 30 days.</Note>}
          {session.hasExpired && !wasDeleted() && !problem && <Note>Your session ended. Sign in again to continue.</Note>}
          {problem && <Note tone="danger">{PROBLEMS[problem]}</Note>}
          <Button label="Sign in" busyLabel="Opening the sign-in page" isBusy={isBusy} onPress={() => void start()} />
          <Text kind="extra">The sign-in page opens in your browser. CircleUp never sees your password.</Text>
        </Card>
      </View>
    </SafeAreaView>
  );
}
