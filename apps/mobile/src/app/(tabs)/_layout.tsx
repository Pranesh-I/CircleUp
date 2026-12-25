import { Tabs } from "expo-router";

/** The bar with their names is below every page, see BottomBar. */
export default function TabLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={() => null}>
      <Tabs.Screen name="index" /><Tabs.Screen name="all-groups" /><Tabs.Screen name="settings" /><Tabs.Screen name="profile" />
    </Tabs>
  );
}
