import { Animated, Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { Schemas } from "@/lib/api/client";
import { initialsOf } from "@/lib/face";
import { countMembers, describeGroupStatus } from "@/lib/format";
import { colourOf } from "@/ui/colours";
import { usePressed } from "@/ui/motion";
import { Text } from "@/ui/parts";
import { display, groupColour, radius, useIsDark, usePlainColours } from "@/ui/theme";
import { GroupPicture } from "./group-picture";
import { countNew } from "./unread";

/** A group in the list, with its banner, or a drawn one in its colour. `handle` stands on the banner. */
export function GroupCard({ group, unread = 0, handle, onPress }: { group: Schemas["Group"]; /** New chat messages. */ unread?: number; handle?: React.ReactNode; onPress: () => void }) {
  const { main, deep, line } = groupColour(colourOf(group), useIsDark());
  const { surface } = usePlainColours();
  const pressed = usePressed(0.98);
  const status = describeGroupStatus(group.status);
  return (
    <Animated.View style={pressed.style}>
    <Pressable accessibilityRole="button" onPress={onPress} {...pressed.handlers} style={[styles.card, { borderColor: deep, backgroundColor: surface }]}>
      <View>
      <Svg width="100%" height={54} viewBox="0 0 360 54" preserveAspectRatio="xMidYMid slice" style={{ backgroundColor: main }}>
        <Circle cx={140} cy={10} r={22} fill="none" stroke={line} strokeWidth={12} opacity={0.5} />
        <Circle cx={236} cy={44} r={34} fill="none" stroke={line} strokeWidth={16} opacity={0.6} />
        <Circle cx={330} cy={14} r={40} fill="none" stroke={deep} strokeWidth={18} opacity={0.5} />
      </Svg>
      <GroupPicture groupId={group.groupId} photoId={group.bannerPhotoId} />
      </View>
      <View style={[styles.photo, { backgroundColor: deep, borderColor: surface }]}><NativeText allowFontScaling={false} style={[styles.initials, { color: surface }]}>{initialsOf(group.name)}</NativeText><GroupPicture groupId={group.groupId} photoId={group.picturePhotoId} isRound /></View>
      <View style={styles.text}>
        <Text kind="heading" style={{ fontSize: 21, lineHeight: 27, fontWeight: "800" }}>{group.name}</Text>
        <Text kind="extra">{countMembers(group.memberCount)}{group.status === "GROUP_STATUS_ACTIVE" ? "" : `, ${status.label.toLowerCase()}`}</Text>
        {unread > 0 && <Text kind="label" tone="accent">{countNew(unread)}</Text>}
        {group.description ? <Text numberOfLines={2}>{group.description}</Text> : null}
      </View>
    </Pressable>
    {handle && <View style={styles.handle}>{handle}</View>}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 2, borderRadius: radius.groupRow, overflow: "hidden" },
  photo: { position: "absolute", left: 14, top: 18, width: 78, height: 78, borderRadius: 39, borderWidth: 5, alignItems: "center", justifyContent: "center" },
  initials: { fontFamily: display, fontSize: 26, lineHeight: 34, fontWeight: "800" },
  handle: { position: "absolute", right: 8, top: 8 },
  text: { minHeight: 74, paddingTop: 8, paddingBottom: 12, paddingRight: 14, paddingLeft: 104 },
});
