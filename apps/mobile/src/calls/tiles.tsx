import { VideoTrack } from "@livekit/react-native";
import { Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import { initialsOf } from "@/lib/face";
import { groupColours, neutral, ownColour, status } from "@/ui/colours";
import { Icon, type IconName } from "@/ui/icons";
import { font } from "@/ui/theme";
import type { CallView } from "./connection";

/** Everybody in the call: their picture, or their initials on their own colour. */
export function Tiles({ people, nameOf }: { people: CallView["people"]; nameOf: (accountId: string) => string }) {
  return (
    <View style={styles.tiles}>
      {people.map((one, i) => {
        const { main } = groupColours[ownColour(one.accountId)];
        const name = nameOf(one.accountId) + (one.isMe ? " (you)" : "");
        const state = one.isSpeaking ? "speaking" : one.hasMicrophone ? "microphone on" : "microphone off";
        const isWide = people.length < 3 || (people.length % 2 === 1 && i === people.length - 1);
        return (
          <View key={one.accountId} accessible accessibilityLabel={`${name}, ${state}`} style={[styles.tile, { flexBasis: isWide ? "100%" : "45%", height: people.length < 3 ? 250 : 170, backgroundColor: main, borderColor: one.isSpeaking ? neutral.surface : "transparent" }]}>
            {one.picture ? <VideoTrack trackRef={one.picture} mirror={one.isMe} objectFit="cover" style={StyleSheet.absoluteFill} />
              : <View style={styles.face}><NativeText allowFontScaling={false} style={styles.initials}>{initialsOf(nameOf(one.accountId)) || "?"}</NativeText></View>}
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

/** White while it is on, dark while it is off. */
export function DeviceButton({ icon, label, isOn, onChange }: { icon: IconName; label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
  const colour = isOn ? neutral.ink : neutral.surface;
  return (
    <Pressable
      accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: isOn }} onPress={() => onChange(!isOn)}
      style={({ pressed }) => [styles.control, { backgroundColor: isOn ? neutral.surface : neutral.ink, opacity: pressed ? 0.85 : 1 }]}
    >
      <Icon name={icon} size={20} isOff={!isOn} color={colour} />
      <NativeText maxFontSizeMultiplier={1.3} style={[styles.controlText, { color: colour }]}>{`${label} ${isOn ? "on" : "off"}`}</NativeText>
    </Pressable>
  );
}

export function LeaveButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.control, { flexBasis: "100%", backgroundColor: status.leaveCall, opacity: pressed ? 0.85 : 1 }]}>
      <NativeText maxFontSizeMultiplier={1.3} style={[styles.controlText, { color: neutral.surface }]}>Leave call</NativeText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "center" },
  tile: { flexGrow: 1, borderRadius: 14, borderWidth: 4, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  face: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: neutral.surface },
  initials: { fontFamily: font, fontSize: 26, lineHeight: 34, fontWeight: "700", color: neutral.ink },
  name: { position: "absolute", left: 8, bottom: 8, maxWidth: "90%", flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 9, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: neutral.surface },
  nameText: { flexShrink: 1, fontFamily: font, fontSize: 13, lineHeight: 18, fontWeight: "600", color: neutral.ink },
  control: { flexGrow: 1, flexBasis: "40%", minHeight: 52, borderRadius: 10, paddingHorizontal: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  controlText: { fontFamily: font, fontSize: 15, lineHeight: 22, fontWeight: "600" },
});
