import { Image } from "expo-image";
import { DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo } from "react";
import { session, useSessionState } from "@/auth";
import { Ringer } from "@/calls/ringer";
import { forgetGroups } from "@/groups/known";
import { forgetUnread } from "@/groups/unread";
import { Presence } from "@/groups/presence";
import { SharingFrame } from "@/location/sharing-bar";
import { registration } from "@/push";
import { PushRegistration, PushTaps } from "@/push/setup";
import { loadSettings } from "@/settings";
import { BottomBar } from "@/ui/bottom-bar";
import { Loading, Page } from "@/ui/parts";
import { display, useIsDark, usePlainColours } from "@/ui/theme";
import { WipeCover } from "@/ui/wipe";

export default function Layout() {
  const state = useSessionState();
  const isDark = useIsDark();
  const { accent, page, ink, line } = usePlainColours();
  const theme = useMemo(() => ({ ...DefaultTheme, dark: isDark, colors: { ...DefaultTheme.colors, primary: accent, background: page, card: page, text: ink, border: line } }), [isDark, accent, page, ink, line]);
  useEffect(() => { void session.restore(); void loadSettings(); }, []);
  // Also when the session ended by itself: the next person must not get the messages of the last one.
  useEffect(() => { if (state !== "signed-out") return; void registration.stop(); forgetGroups(); forgetUnread(); void Image.clearMemoryCache(); }, [state]);
  if (state === "loading") return <Page><Loading /></Page>;
  const isIn = state === "signed-in";
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <BottomBar isShown={isIn}>
      <SharingFrame isIn={isIn}>
      <Stack screenOptions={{ headerTintColor: accent, headerTitleStyle: { fontFamily: display, fontWeight: "700" }, headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
        <Stack.Protected guard={isIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="register" options={{ title: "Set up your account" }} />
          <Stack.Screen name="invite" options={{ title: "Invitation" }} />
          <Stack.Screen name="delete-account" options={{ title: "Delete your account" }} />
          <Stack.Screen name="account/name" options={{ title: "Your name" }} />
          <Stack.Screen name="account/contacts" options={{ title: "Email" }} />
          <Stack.Screen name="account/notifications" options={{ title: "Notifications" }} />
          <Stack.Screen name="account/blocked" options={{ title: "Blocked people" }} />
          <Stack.Screen name="debts" options={{ title: "All your debts" }} />
          <Stack.Screen name="groups/[groupId]" options={{ headerShown: false }} />
          <Stack.Screen name="groups/new" options={{ title: "New group" }} />
          <Stack.Screen name="incoming/[groupId]/[callId]" options={{ headerShown: false, animation: "fade", presentation: "transparentModal" }} />
        </Stack.Protected>
        <Stack.Protected guard={!isIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
      </Stack>
      </SharingFrame>
      </BottomBar>
      {isIn && <><Ringer /><PushRegistration /><PushTaps /><Presence /></>}
      <WipeCover />
    </ThemeProvider>
  );
}
