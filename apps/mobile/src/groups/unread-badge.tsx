import { StyleSheet, Text as NativeText, View } from "react-native";
import { font, usePlainColours } from "@/ui/theme";
import { shortCount } from "./unread";

/** In the corner of a round button. Whatever it stands on says the number in its spoken label. */
export function UnreadBadge({ count, style }: { count: number; style?: object }) {
  const { surface } = usePlainColours();
  if (!count) return null;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.badge, { borderColor: surface }, style]}>
      <NativeText allowFontScaling={false} style={styles.text}>{shortCount(count)}</NativeText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: "absolute", top: -5, right: -7, minWidth: 24, height: 24, borderRadius: 12, borderWidth: 2, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", backgroundColor: "#c4214b" },
  text: { fontFamily: font, fontSize: 12, lineHeight: 16, fontWeight: "700", color: "#ffffff" },
});
