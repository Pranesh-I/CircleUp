import { Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { initialsOf } from "@/lib/face";
import type { CallPosition } from "@/settings";
import { groupColours, neutral, status } from "@/ui/colours";
import { Icon } from "@/ui/icons";
import { Text } from "@/ui/parts";
import { Pop, Pulse } from "@/ui/motion";
import { display, usePlainColours } from "@/ui/theme";
import type { ColourName } from "@/ui/colours";

/** Somebody calls: over the page, where the person wants it. The page behind it is darker, and cannot be pressed by mistake. */
export function RingingCard({ title, text, colour = "blue", position, isBusy = false, onDecline, onAccept, children }: {
  title: string; text: string; colour?: ColourName; position: CallPosition; isBusy?: boolean; onDecline: () => void; onAccept?: () => void; children?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const colours = usePlainColours();
  const { main, onMain } = groupColours[colour];
  const isHuge = position === "huge";
  const size = isHuge ? 120 : 62;
  return (
    <View style={[styles.shade, { paddingTop: insets.top + 14 }, isHuge && { justifyContent: "center", paddingTop: 14 }, position === "left" && { alignItems: "flex-start" }, position === "right" && { alignItems: "flex-end" }]}>
      <Pop style={{ width: isHuge ? "94%" : 232 }}>
      <View accessibilityViewIsModal accessibilityLiveRegion="assertive" style={[styles.card, { borderColor: main, backgroundColor: colours.surface, paddingVertical: isHuge ? 36 : 16, gap: isHuge ? 14 : 6 }]}>
        <View style={styles.photo}>
        <Pulse size={size} color={main} />
        <View style={[styles.photo, { width: size, height: size, borderRadius: size / 2, backgroundColor: main }]}>
          <NativeText allowFontScaling={false} style={{ fontFamily: display, fontWeight: "800", fontSize: size * 0.38, lineHeight: size * 0.5, color: onMain }}>{initialsOf(title) || "?"}</NativeText>
        </View>
        </View>
        <Text kind="heading" numberOfLines={2} style={[{ textAlign: "center" }, isHuge && { fontSize: 32, lineHeight: 39 }]}>{title}</Text>
        <Text style={[{ textAlign: "center" }, isHuge && { fontSize: 18, lineHeight: 26 }]}>{text}</Text>
        {children}
        <View style={styles.buttons}>
          <Round label="Decline" colour={status.danger} isDisabled={isBusy} onPress={onDecline} isDecline />
          <Round label="Accept" colour={status.answer} isDisabled={isBusy || !onAccept} onPress={() => onAccept?.()} />
        </View>
      </View>
      </Pop>
    </View>
  );
}

function Round({ label, colour, isDisabled, isDecline = false, onPress }: { label: string; colour: string; isDisabled: boolean; isDecline?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: isDisabled }} disabled={isDisabled} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", gap: 3, opacity: isDisabled ? 0.5 : pressed ? 0.8 : 1 })}>
      <View style={[styles.round, { backgroundColor: colour }]}><View style={isDecline && { transform: [{ rotate: "135deg" }] }}><Icon name="calls" size={26} color={neutral.surface} /></View></View>
      <Text kind="label" style={{ fontSize: 13, lineHeight: 18 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, alignItems: "center", padding: 14, backgroundColor: "#17161f66" },
  card: { borderWidth: 4, borderRadius: 22, paddingHorizontal: 14, alignItems: "center" },
  photo: { alignItems: "center", justifyContent: "center" },
  buttons: { flexDirection: "row", gap: 40, marginTop: 8 },
  round: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" },
});
