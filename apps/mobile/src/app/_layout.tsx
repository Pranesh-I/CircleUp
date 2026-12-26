import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useColorScheme } from "react-native";
import { session, useSessionState } from "@/auth";
import { Ringer } from "@/calls/ringer";
import { SharingFrame } from "@/location/sharing-bar";
import { registration } from "@/push";
import { PushRegistration } from "@/push/setup";
import { Loading, Page } from "@/ui/parts";
import { font, useColours } from "@/ui/theme";

export default function Layout() {
  const state = useSessionState();
  const colours = useColours();
  const base = useColorScheme() === "dark" ? DarkTheme : DefaultTheme;
  useEffect(() => { void session.restore(); }, []);
  // Also when the session ended by itself: the next person must not get the messages of the last one.
  useEffect(() => { if (state === "signed-out") void registration.stop(); }, [state]);
  if (state === "loading") return <Page><Loading /></Page>;
  const isIn = state === "signed-in";
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, primary: colours.accent, background: colours.page, card: colours.page, text: colours.ink, border: colours.line } }}>
      <StatusBar style="auto" />
      <SharingFrame isIn={isIn}>
      <Stack screenOptions={{ headerTintColor: colours.accent, headerTitleStyle: { fontFamily: font, fontWeight: "700" }, headerBackButtonDisplayMode: "minimal" }}>
        <Stack.Protected guard={isIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="register" options={{ title: "Set up your account" }} />
          <Stack.Screen name="invite" options={{ title: "Invitation" }} />
          <Stack.Screen name="groups/new" options={{ title: "New group" }} />
          <Stack.Screen name="groups/[groupId]/members/index" options={{ title: "Members" }} />
          <Stack.Screen name="groups/[groupId]/index" options={{ title: "Group" }} />
          <Stack.Screen name="groups/[groupId]/calls/index" options={{ title: "Calls" }} />
          <Stack.Screen name="groups/[groupId]/calls/[callId]" options={{ title: "Call" }} />
          <Stack.Screen name="groups/[groupId]/map/index" options={{ title: "Map" }} />
          <Stack.Screen name="groups/[groupId]/map/share" options={{ title: "Share your location" }} />
          <Stack.Screen name="groups/[groupId]/map/pin" options={{ title: "Add a pin" }} />
          <Stack.Screen name="groups/[groupId]/photos/index" options={{ title: "Photos" }} />
          <Stack.Screen name="groups/[groupId]/photos/add" options={{ title: "Add photos" }} />
          <Stack.Screen name="groups/[groupId]/photos/[photoId]" options={{ title: "Photo" }} />
          <Stack.Screen name="groups/[groupId]/expenses/index" options={{ title: "Expenses" }} />
          <Stack.Screen name="groups/[groupId]/expenses/new" options={{ title: "Add an expense" }} />
          <Stack.Screen name="groups/[groupId]/expenses/payments" options={{ title: "Payments" }} />
          <Stack.Screen name="groups/[groupId]/expenses/[expenseId]/index" options={{ title: "Expense" }} />
          <Stack.Screen name="groups/[groupId]/expenses/[expenseId]/edit" options={{ title: "Change an expense" }} />
          <Stack.Screen name="groups/[groupId]/events/index" options={{ title: "Events" }} />
          <Stack.Screen name="groups/[groupId]/events/new" options={{ title: "Plan an event" }} />
          <Stack.Screen name="groups/[groupId]/events/[eventId]/index" options={{ title: "Event" }} />
          <Stack.Screen name="groups/[groupId]/events/[eventId]/edit" options={{ title: "Change an event" }} />
          <Stack.Screen name="incoming/[groupId]/[callId]" options={{ headerShown: false, animation: "fade" }} />
        </Stack.Protected>
        <Stack.Protected guard={!isIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
      </Stack>
      </SharingFrame>
      {isIn && <><Ringer /><PushRegistration /></>}
    </ThemeProvider>
  );
}
