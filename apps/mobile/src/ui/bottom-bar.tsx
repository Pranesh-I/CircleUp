import { usePathname, useRouter } from "expo-router";
import { Animated, Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "./icons";
import { useSignOut } from "./sign-out";
import { useFollow } from "./motion";
import { font, usePlainColours } from "./theme";
import { Toasts } from "./toasts";
import { useIsTyping } from "./use-is-typing";

const PAGES = [["/settings", "Settings", "settings"], ["/", "Home", "home"], ["/profile", "Profile", "profile"]] as const;
/** A call fills the screen, and the bar must not take away its buttons. */
const isInCall = (pathname: string) => /^\/groups\/[^/]+\/calls\/[^/]+/.test(pathname);

/** Below every page while somebody is signed in. */
export function BottomBar({ isShown, children }: { isShown: boolean; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { ask, dialog } = useSignOut();
  const isTyping = useIsTyping();
  const colours = usePlainColours();
  const hasBar = isShown && !isInCall(pathname) && !isTyping;
  return (
    <View style={{ flex: 1 }}>
      <SafeAreaInsetsContext.Provider value={hasBar ? { ...insets, bottom: 0 } : insets}><View style={{ flex: 1 }}>{children}<Toasts above={12} /></View></SafeAreaInsetsContext.Provider>
      {hasBar && (
        <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: colours.surface, borderColor: colours.line, paddingBottom: Math.max(insets.bottom, 10) }]}>
          {PAGES.map(([address, label, icon]) => (
            <Item key={address} label={label} icon={icon} isCurrent={pathname === address} onPress={() => { if (pathname !== address) router.dismissTo(address); }} />
          ))}
          <Item label="Sign out" icon="sign-out" isCurrent={false} onPress={ask} />
        </View>
      )}
      {isShown && dialog}
    </View>
  );
}

function Item({ label, icon, isCurrent, onPress }: { label: string; icon: IconName; isCurrent: boolean; onPress: () => void }) {
  const colours = usePlainColours();
  const value = useFollow(isCurrent, 260);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: isCurrent }} onPress={onPress} style={styles.item}>
      <View style={styles.icon}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 17, backgroundColor: colours.ink, opacity: value, transform: [{ scaleX: value.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]} />
        <View><Icon name={icon} size={23} color={isCurrent ? colours.surface : colours.ink} /></View>
      </View>
      <NativeText maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.label, { color: colours.ink }]}>{label}</NativeText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", paddingTop: 8, paddingHorizontal: 8, borderTopWidth: 1 },
  item: { flex: 1, minHeight: 52, alignItems: "center", gap: 2 },
  icon: { width: 62, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: font, fontSize: 12, lineHeight: 16, fontWeight: "600" },
});
