import { VideoTrack } from "@livekit/react-native";
import { Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import { initialsOf } from "@/lib/face";
import { groupColours, neutral, ownColour, status } from "@/ui/colours";
import { Icon, type IconName } from "@/ui/icons";
import { display, font } from "@/ui/theme";
import type { CallView } from "./connection";

/** Everybody in the call: their picture, or their initials on their own colour. */
export function Tiles({ people, nameOf }: { people: CallView["people"]; nameOf: (accountId: string) => string }) {
  const isPair = people.length < 3;
  return (
    <View style={styles.tiles}>
      {people.map((one) => {
        const { main, onMain } = groupColours[ownColour(one.accountId)];
        const name = nameOf(one.accountId) + (one.isMe ? " (you)" : "");
        const state = one.isSpeaking ? "speaking" : one.hasMicrophone ? "microphone on" : "microphone off";
        return (
          <View key={one.accountId} accessible accessibilityLabel={`${name}, ${state}`} style={[styles.tile, { width: isPair ? "100%" : "48%", aspectRatio: isPair ? 1.35 : 0.95, backgroundColor: main, borderColor: one.isSpeaking ? neutral.surface : "transparent" }]}>
            {one.picture ? <VideoTrack trackRef={one.picture} mirror={one.isMe} objectFit="cover" style={StyleSheet.absoluteFill} />
              : <NativeText allowFontScaling={false} style={[styles.initials, { color: onMain }]}>{initialsOf(nameOf(one.accountId)) || "?"}</NativeText>}
            <View style={styles.name}>
              <Icon name="microphone" size={14} color={neutral.ink} isOff={!one.hasMicrophone} />
              <NativeText numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.nameText}>{name}</NativeText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** White while it is on, dark while it is off. The word says what is the case, and the switch says it to a screen reader. */
export function DeviceButton({ icon, label, isOn, onChange }: { icon: IconName; label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: isOn }} onPress={() => onChange(!isOn)} style={styles.control}>
      <View style={[styles.round, isOn ? { backgroundColor: neutral.surface } : { backgroundColor: neutral.ink, borderWidth: 2, borderColor: neutral.surface }]}><Icon name={icon} size={26} isOff={!isOn} color={isOn ? neutral.ink : neutral.surface} /></View>
      <NativeText maxFontSizeMultiplier={1.3} style={styles.controlText}>{`${label} ${isOn ? "on" : "off"}`}</NativeText>
    </Pressable>
  );
}

export function LeaveButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Leave call" onPress={onPress} style={styles.control}>
      <View style={[styles.round, { backgroundColor: status.leaveCall }]}><View style={{ transform: [{ rotate: "135deg" }] }}><Icon name="calls" size={26} color={neutral.surface} /></View></View>
      <NativeText maxFontSizeMultiplier={1.3} style={styles.controlText}>Leave</NativeText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "center" },
  tile: { borderRadius: 18, borderWidth: 4, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  initials: { fontFamily: display, fontSize: 48, lineHeight: 62, fontWeight: "800" },
  name: { position: "absolute", left: 8, bottom: 8, maxWidth: "90%", flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 9, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: neutral.surface },
  nameText: { flexShrink: 1, fontFamily: font, fontSize: 13, lineHeight: 18, fontWeight: "600", color: neutral.ink },
  control: { minWidth: 92, alignItems: "center", gap: 6 },
  round: { width: 62, height: 62, borderRadius: 31, alignItems: "center", justifyContent: "center" },
  controlText: { fontFamily: font, fontSize: 13, lineHeight: 18, fontWeight: "600", color: neutral.surface },
});
