import { Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { Schemas } from "@/lib/api/client";
import { initialsOf } from "@/lib/face";
import { countMembers, describeGroupStatus } from "@/lib/format";
import { colourOf, groupColours, neutral } from "@/ui/colours";
import { Text } from "@/ui/parts";
import { display, radius } from "@/ui/theme";
import { GroupPicture } from "./group-picture";

/** A group in the list, with its banner, or a drawn one in its colour. */
export function GroupCard({ group, onPress }: { group: Schemas["Group"]; onPress: () => void }) {
  const { main, deep, line } = groupColours[colourOf(group)];
  const status = describeGroupStatus(group.status);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.card, { borderColor: deep }, pressed && { opacity: 0.85 }]}>
      <View>
      <Svg width="100%" height={54} viewBox="0 0 360 54" preserveAspectRatio="xMidYMid slice" style={{ backgroundColor: main }}>
        <Circle cx={140} cy={10} r={22} fill="none" stroke={line} strokeWidth={12} opacity={0.5} />
        <Circle cx={236} cy={44} r={34} fill="none" stroke={line} strokeWidth={16} opacity={0.6} />
        <Circle cx={330} cy={14} r={40} fill="none" stroke={deep} strokeWidth={18} opacity={0.5} />
      </Svg>
      <GroupPicture groupId={group.groupId} photoId={group.bannerPhotoId} />
      </View>
      <View style={[styles.photo, { backgroundColor: deep }]}><NativeText allowFontScaling={false} style={styles.initials}>{initialsOf(group.name)}</NativeText><GroupPicture groupId={group.groupId} photoId={group.picturePhotoId} isRound /></View>
      <View style={styles.text}>
        <Text kind="heading" style={{ fontSize: 21, lineHeight: 27, fontWeight: "800" }}>{group.name}</Text>
        <Text kind="extra">{countMembers(group.memberCount)}{group.status === "GROUP_STATUS_ACTIVE" ? "" : `, ${status.label.toLowerCase()}`}</Text>
        {group.description ? <Text numberOfLines={2}>{group.description}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 2, borderRadius: radius.groupRow, overflow: "hidden", backgroundColor: neutral.surface },
  photo: { position: "absolute", left: 14, top: 18, width: 78, height: 78, borderRadius: 39, borderWidth: 5, borderColor: neutral.surface, alignItems: "center", justifyContent: "center" },
  initials: { fontFamily: display, fontSize: 26, lineHeight: 34, fontWeight: "800", color: neutral.surface },
  text: { minHeight: 74, paddingTop: 8, paddingBottom: 12, paddingRight: 14, paddingLeft: 104 },
});
