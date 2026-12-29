import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useState } from "react";
import { Animated, Pressable, StyleSheet, Text as NativeText, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "@/auth";
import { GroupPicture } from "@/groups/group-picture";
import { loadMine } from "@/groups/load";
import { waitingToken } from "@/groups/links";
import { loadUnread, spokenNew, useUnread } from "@/groups/unread";
import { UnreadBadge } from "@/groups/unread-badge";
import type { Schemas } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { initialsOf } from "@/lib/face";
import { countMembers } from "@/lib/format";
import { inOrder, useSettings } from "@/settings";
import { colourOf, groupColours, neutral } from "@/ui/colours";
import { lastStart, moveStart, ON_OVAL } from "@/ui/half-dozen";
import { Icon } from "@/ui/icons";
import { glide, Pop, useFollow } from "@/ui/motion";
import { at, Oval, OvalLabel, RoundButton, useOval } from "@/ui/oval";
import { Button, Card, ErrorNote, Loading, Page, Text } from "@/ui/parts";
import { display, EDGE, font, useIsDark, usePlainColours } from "@/ui/theme";
import { useData } from "@/ui/use-data";
import { Wallpaper } from "@/ui/wallpaper";

/** The groups on the half oval. It is also where somebody arrives who still has to register. */
export default function Home() {
  const router = useRouter();
  const { height } = useWindowDimensions();
  const { wallpaper, order } = useSettings();
  const { data, error } = useData("groups", loadMine);
  useData("unread", () => loadUnread(api), 20_000);
  const isKnown = data !== undefined;
  // A link that was opened before signing in or registering goes on here.
  useFocusEffect(useCallback(() => { if (isKnown && waitingToken("invite")) router.push("/invite"); }, [isKnown, router]));

  const reason = error instanceof ApiError ? error.reason : undefined;
  if (reason === "ACCOUNT_NOT_REGISTERED") {
    return (
      <Plain title="Welcome to CircleUp" text="Your account is not set up yet. It takes a minute.">
        <Button label="Set up my account" onPress={() => router.push("/register")} />
      </Plain>
    );
  }
  // Also after it worked a moment ago: nothing from before may stay on the screen.
  if (reason === "ACCOUNT_NOT_ACTIVE") {
    return <Plain title="This account is not active" text="It was suspended or deleted, so you cannot use CircleUp with it. If you think this is a mistake, contact the CircleUp administrator." />;
  }
  const waiting = data?.invitations.length ?? 0;
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style="light" />
      <Wallpaper name={wallpaper} height={Math.min(400, height * 0.5)} />
      <GroupsOval groups={data && inOrder(data.groups, order)} />
      <View style={styles.below}>
        {!data && !error && <Card><Loading /></Card>}
        {error !== undefined && <Card><ErrorNote error={error} /></Card>}
        {data?.groups.length === 0 && (
          <Card>
            <Text kind="heading">You are not in a group yet</Text>
            <Text>Create one, or open an invitation that somebody sent you.</Text>
            <Button label="Create a group" icon="add" onPress={() => router.push("/groups/new")} />
            <Button kind="ordinary" label="Open an invitation link" onPress={() => router.push("/invite")} />
          </Card>
        )}
        {waiting > 0 && <Button label={waiting === 1 ? "1 invitation for you" : `${waiting} invitations for you`} onPress={() => router.navigate("/all-groups")} />}
      </View>
    </View>
  );
}

const Plain = ({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) => (
  <SafeAreaView style={{ flex: 1 }}><Page><Text kind="title">{title}</Text><Text>{text}</Text>{children}</Page></SafeAreaView>
);

function GroupsOval({ groups = [] }: { groups?: Schemas["Group"][] }) {
  const router = useRouter();
  const isDark = useIsDark();
  const { ink, surface, line } = usePlainColours();
  const [start, setStart] = useState(0);
  const unread = useUnread();
  const [heldId, setHeldId] = useState<string>();
  const first = Math.min(start, lastStart(groups.length)); // The list can become shorter.
  const shown = groups.slice(first, first + ON_OVAL);
  const arrows = useOval("home", ON_OVAL + 2).points;
  const { points, ...oval } = useOval("home", shown.length);
  const held = shown.find((group) => group.groupId === heldId);
  const colour = held ? groupColours[colourOf(held)] : { main: neutral.ink, onMain: neutral.surface };
  const arrow = (step: 1 | -1, point: { x: number; y: number }) => {
    const isEnd = moveStart(first, step, groups.length) === first;
    return (
      <View style={at(point, 46)}>
        <RoundButton label={step < 0 ? "Previous group" : "Next group"} size={46} isDisabled={isEnd} onPress={() => { glide(); setStart(moveStart(first, step, groups.length)); }} style={{ backgroundColor: surface }}>
          <Icon name={step < 0 ? "previous" : "next"} size={20} color={isEnd ? neutral.disabledArrow : ink} />
        </RoundButton>
      </View>
    );
  };
  return (
    <Oval {...oval} fill={colour.main} line={isDark ? line : neutral.surface}>
      <View style={[styles.middle, { top: 92 + oval.above }]}>
        {held ? (
          <>
            <NativeText numberOfLines={2} maxFontSizeMultiplier={1.2} style={[styles.title, { color: colour.onMain }]}>{held.name}</NativeText>
            <NativeText maxFontSizeMultiplier={1.2} style={[styles.count, { color: colour.onMain }]}>{countMembers(held.memberCount)}</NativeText>
          </>
        ) : (
          <>
            <NativeText accessibilityRole="header" maxFontSizeMultiplier={1.2} style={[styles.title, { color: colour.onMain }]}>Your groups</NativeText>
            <Pressable accessibilityRole="button" onPress={() => router.navigate("/all-groups")} style={({ pressed }) => [styles.all, pressed && { opacity: 0.8 }]}>
              <NativeText maxFontSizeMultiplier={1.2} style={styles.allText}>See all groups</NativeText>
            </Pressable>
          </>
        )}
      </View>
      {groups.length > ON_OVAL && <>{arrow(-1, arrows[0]!)}{arrow(1, arrows.at(-1)!)}</>}
      {shown.map((group, i) => {
        const { main, onMain } = groupColours[colourOf(group)];
        const isHeld = group === held;
        const count = unread.get(group.groupId) ?? 0;
        const side = Math.sign(Math.round(points[i]!.x - oval.width / 2));
        const depth = points[i]!.y - oval.above;
        const shift = depth > 280 ? 8 : depth > 200 ? 14 : 0; // Away from the neighbour below.
        return (
          <View key={group.groupId} style={[at(points[i]!, 62), { zIndex: isHeld ? ON_OVAL + 1 : side < 0 ? ON_OVAL - i : i }]}>
            <Pop delay={i * 55}>
              <Bouncing isHeld={isHeld}>
                <Pressable
                  accessibilityRole="button" accessibilityLabel={`Open ${group.name}${spokenNew(count)}`} delayLongPress={250} onLongPress={() => setHeldId(group.groupId)} onPressOut={() => setHeldId(undefined)}
                  onPress={() => router.push({ pathname: "/groups/[groupId]", params: { groupId: group.groupId } })}
                  style={[styles.group, { backgroundColor: main }]}
                >
                  <NativeText allowFontScaling={false} style={[styles.initials, { color: onMain }]}>{initialsOf(group.name)}</NativeText>
                  <GroupPicture groupId={group.groupId} photoId={group.picturePhotoId} isRound />
                </Pressable>
                <UnreadBadge count={count} />
              </Bouncing>
            </Pop>
            {!isHeld && <OvalLabel lines={2} width={78} shift={side * shift}>{group.name}</OvalLabel>}
          </View>
        );
      })}
    </Oval>
  );
}

/** The group under the finger comes forward. */
function Bouncing({ isHeld, children }: { isHeld: boolean; children: React.ReactNode }) {
  const value = useFollow(isHeld, 200);
  return <Animated.View style={{ transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.25] }) }] }}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  below: { flex: 1, justifyContent: "flex-end", padding: EDGE, gap: 12 },
  middle: { position: "absolute", left: "23%", right: "23%", alignItems: "center", gap: 10 },
  title: { fontFamily: display, fontSize: 28, lineHeight: 34, fontWeight: "800", textAlign: "center" },
  count: { fontFamily: font, fontSize: 14, lineHeight: 20, fontWeight: "500" },
  all: { minHeight: 46, borderRadius: 23, paddingHorizontal: 20, justifyContent: "center", backgroundColor: neutral.surface },
  allText: { fontFamily: font, fontSize: 15, lineHeight: 22, fontWeight: "600", color: neutral.ink },
  group: { width: 62, height: 62, borderRadius: 31, borderWidth: 4, borderColor: neutral.surface, alignItems: "center", justifyContent: "center" },
  initials: { fontFamily: display, fontSize: 23, lineHeight: 30, fontWeight: "800" },
});
