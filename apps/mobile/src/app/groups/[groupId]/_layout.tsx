import { Stack } from "expo-router";
import { GroupFrame } from "@/groups/frame";
import { display, useColours } from "@/ui/theme";

/** The pages with the half oval change places without moving. All others lie on top of one of them, with a way back. */
const section = { headerShown: false, animation: "none" } as const;

export default function GroupLayout() {
  return <GroupFrame><Pages /></GroupFrame>;
}

function Pages() {
  const colours = useColours();
  return (
    <Stack screenOptions={{
      headerTintColor: colours.accent, headerStyle: { backgroundColor: colours.page }, headerTitleStyle: { fontFamily: display, fontWeight: "700", color: colours.ink }, headerShadowVisible: false,
      headerBackButtonDisplayMode: "minimal", contentStyle: { backgroundColor: colours.page },
    }}>
      <Stack.Screen name="index" options={section} />
      <Stack.Screen name="chat" options={section} />
      <Stack.Screen name="members/index" options={section} />
      <Stack.Screen name="photos/index" options={section} />
      <Stack.Screen name="expenses/index" options={section} />
      <Stack.Screen name="expenses/new" options={section} />
      <Stack.Screen name="events/index" options={section} />
      <Stack.Screen name="events/new" options={section} />
      <Stack.Screen name="map/index" options={section} />
      <Stack.Screen name="calls/index" options={section} />
      <Stack.Screen name="invite" options={{ title: "Invite people" }} />
      <Stack.Screen name="settings" options={{ title: "Group settings" }} />
      <Stack.Screen name="photos/add" options={{ title: "Add photos" }} />
      <Stack.Screen name="photos/[photoId]" options={{ title: "Photo" }} />
      <Stack.Screen name="map/share" options={{ title: "Share your location" }} />
      <Stack.Screen name="map/pin" options={{ title: "Add a pin" }} />
      <Stack.Screen name="expenses/payments" options={{ title: "Payments" }} />
      <Stack.Screen name="expenses/[expenseId]/index" options={{ title: "Expense" }} />
      <Stack.Screen name="expenses/[expenseId]/edit" options={{ title: "Change an expense" }} />
      <Stack.Screen name="events/polls/index" options={{ title: "Polls" }} />
      <Stack.Screen name="events/polls/new" options={{ title: "Ask the group" }} />
      <Stack.Screen name="events/[eventId]/index" options={{ title: "Event" }} />
      <Stack.Screen name="events/[eventId]/edit" options={{ title: "Change an event" }} />
      <Stack.Screen name="calls/[callId]" options={{ headerShown: false }} />
    </Stack>
  );
}
