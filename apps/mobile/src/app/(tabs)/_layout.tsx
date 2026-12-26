import { Tabs } from "expo-router";
import { font, useColours } from "@/ui/theme";

/** Notifications follow with their screen: a page that is not built yet gets no menu item. */
export default function TabLayout() {
  const colours = useColours();
  return (
    <Tabs screenOptions={{
      tabBarActiveTintColor: colours.accent, tabBarInactiveTintColor: colours.muted, tabBarIconStyle: { display: "none" },
      tabBarLabelStyle: { fontFamily: font, fontSize: 14, lineHeight: 20, fontWeight: "700" }, tabBarLabelPosition: "beside-icon", headerTitleStyle: { fontFamily: font, fontWeight: "700" },
    }}>
      <Tabs.Screen name="index" options={{ title: "Groups" }} />
      <Tabs.Screen name="debts" options={{ title: "Debts" }} />
      <Tabs.Screen name="profile" options={{ title: "Profile" }} />
    </Tabs>
  );
}
