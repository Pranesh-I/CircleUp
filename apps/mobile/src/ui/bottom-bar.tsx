import { usePathname, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { neutral } from "./colours";
import { Icon, type IconName } from "./icons";
import { useSignOut } from "./sign-out";
import { font } from "./theme";

const PAGES = [["/settings", "Settings", "settings"], ["/", "Home", "home"], ["/profile", "Profile", "profile"]] as const;
/** A call fills the screen, and the bar must not take away its buttons. */
const isInCall = (pathname: string) => /^\/groups\/[^/]+\/calls\/[^/]+/.test(pathname);

/** Below every page while somebody is signed in. */
export function BottomBar({ isShown, children }: { isShown: boolean; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { ask, dialog } = useSignOut();
  const [isTyping, setTyping] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  const hasBar = isShown && !isInCall(pathname) && !isTyping;
  return (
    <View style={{ flex: 1 }}>
      <SafeAreaInsetsContext.Provider value={hasBar ? { ...insets, bottom: 0 } : insets}><View style={{ flex: 1 }}>{children}</View></SafeAreaInsetsContext.Provider>
      {hasBar && (
        <View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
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
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: isCurrent }} onPress={onPress} style={styles.item}>
      <View style={[styles.icon, isCurrent && { backgroundColor: neutral.ink }]}><Icon name={icon} size={23} color={isCurrent ? neutral.surface : neutral.ink} /></View>
      <NativeText maxFontSizeMultiplier={1.3} numberOfLines={1} style={styles.label}>{label}</NativeText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", paddingTop: 8, paddingHorizontal: 8, backgroundColor: neutral.surface, borderTopWidth: 1, borderColor: neutral.softLine },
  item: { flex: 1, minHeight: 52, alignItems: "center", gap: 2 },
  icon: { width: 62, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: font, fontSize: 12, lineHeight: 16, fontWeight: "600", color: neutral.ink },
});
