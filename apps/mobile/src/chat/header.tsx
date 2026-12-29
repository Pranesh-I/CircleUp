import { useRouter } from "expo-router";
import { Animated, Pressable, StyleSheet, TextInput, View } from "react-native";
import { api } from "@/auth";
import { useGroupFrame } from "@/groups/frame";
import { countMembers } from "@/lib/format";
import { allMembers, loadNames } from "@/lib/people";
import { Icon } from "@/ui/icons";
import { FanOut, useFollow } from "@/ui/motion";
import { Face, Text } from "@/ui/parts";
import { font, useColours } from "@/ui/theme";
import { useData } from "@/ui/use-data";

const FACES = 3;

/** Who is in the conversation, and the search that grows over it. `wanted` is undefined while nobody searches. */
export function ChatHeader({ wanted, result, onSearch, onStep }: { wanted: string | undefined; result: string; onSearch: (text: string | undefined) => void; onStep?: (by: 1 | -1) => void }) {
  const { groupId, group, me } = useGroupFrame()!;
  const colours = useColours();
  const router = useRouter();
  const isSearching = wanted !== undefined;
  const value = useFollow(isSearching, 280, false);
  const { data } = useData(`${groupId} people`, async () => {
    const members = await allMembers(api, groupId);
    return { members, names: await loadNames(api, members.slice(0, FACES).map((one) => one.accountId)) };
  }, 30_000);
  const online = data?.members.filter((one) => one.online || one.accountId === me).length;
  return (
    <View style={[styles.header, { borderColor: colours.line }]}>
      <Pressable
        accessibilityRole="button" accessibilityHint="Shows the members" onPress={() => router.replace({ pathname: "/groups/[groupId]/members", params: { groupId } })} style={styles.people}
        importantForAccessibility={isSearching ? "no-hide-descendants" : "auto"}
      >
        {data && (
          <FanOut size={36}>
            {data.members.slice(0, FACES).map((one) => <View key={one.accountId} style={[styles.ring, { borderColor: colours.surface }]}><Face accountId={one.accountId} name={data.names[one.accountId] ?? ""} size={32} isColoured /></View>)}
          </FanOut>
        )}
        <View style={{ flex: 1 }}>
          <Text kind="label" numberOfLines={1}>{group ? countMembers(group.memberCount) : " "}</Text>
          {online ? <View style={styles.online}><View style={styles.dot} /><Text kind="extra" style={{ fontSize: 13, lineHeight: 18 }}>{`${online} online`}</Text></View> : null}
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Search in this chat" onPress={() => onSearch("")} style={styles.open}><Icon name="search" color={colours.ink} /></Pressable>
      <Animated.View
        pointerEvents={isSearching ? "auto" : "none"} importantForAccessibility={isSearching ? "auto" : "no-hide-descendants"}
        style={[styles.search, {
          backgroundColor: colours.surface, left: value.interpolate({ inputRange: [0, 1], outputRange: ["84%", "0%"] }), opacity: value.interpolate({ inputRange: [0, 0.3], outputRange: [0, 1], extrapolate: "clamp" }),
        }]}
      >
        {isSearching && (
          <TextInput
            autoFocus accessibilityLabel="Search in this chat" placeholder="Search" placeholderTextColor={colours.muted} value={wanted} onChangeText={onSearch} autoCorrect={false} returnKeyType="search"
            selectionColor={colours.accent} style={[styles.field, { color: colours.ink, backgroundColor: colours.page }]}
          />
        )}
        {result ? <Text kind="extra" accessibilityLiveRegion="polite" numberOfLines={1}>{result}</Text> : null}
        {onStep && (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Older match" onPress={() => onStep(1)} style={styles.small}><Icon name="up" size={20} color={colours.ink} /></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Newer match" onPress={() => onStep(-1)} style={styles.small}><Icon name="down" size={20} color={colours.ink} /></Pressable>
          </>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="Close the search" onPress={() => onSearch(undefined)} style={styles.small}><Icon name="close" size={20} color={colours.ink} /></Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 12, paddingRight: 6, borderBottomWidth: 1 },
  people: { flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10 },
  ring: { borderWidth: 2, borderRadius: 18 },
  online: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#1fb35c" },
  open: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  search: { position: "absolute", right: 0, top: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 12, paddingRight: 6, overflow: "hidden" },
  field: { flex: 1, minWidth: 0, height: 42, borderRadius: 21, paddingHorizontal: 16, paddingVertical: 0, fontFamily: font, fontSize: 16 },
  small: { width: 38, height: 44, alignItems: "center", justifyContent: "center" },
});
