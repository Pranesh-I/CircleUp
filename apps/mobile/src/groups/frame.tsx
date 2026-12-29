import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/auth";
import { type Schemas, unwrap } from "@/lib/api/client";
import { initialsOf } from "@/lib/face";
import { countMembers, describeGroupStatus, describeMissing } from "@/lib/format";
import { colourOf, neutral } from "@/ui/colours";
import { Icon, type IconName } from "@/ui/icons";
import { Pop, useDecoded } from "@/ui/motion";
import { at, Oval, OvalLabel, RoundButton, useOval } from "@/ui/oval";
import { display, EDGE, font, groupColour, GroupColourContext, radius, useColours, useIsDark, usePlainColours } from "@/ui/theme";
import { useData } from "@/ui/use-data";
import { GroupPicture } from "./group-picture";
import { UnreadBadge } from "./unread-badge";
import { loadUnread, spokenNew, useUnread } from "./unread";
import { knownGroup, rememberGroups } from "./known";

/** The members are behind the group itself, in the middle. */
const SECTIONS = [
  { name: "chat", label: "Chat", icon: "chat" }, { name: "photos", label: "Photos", icon: "photos" }, { name: "expenses", label: "Expenses", icon: "expenses", shift: -13 },
  { name: "events", label: "Events", icon: "events", shift: 11 }, { name: "map", label: "Map", icon: "map" }, { name: "calls", label: "Calls", icon: "calls" },
] as const satisfies { name: string; label: string; icon: IconName; shift?: number }[];
export type Section = (typeof SECTIONS)[number]["name"] | "members";

interface Frame { groupId: string; minimum?: number; group?: Schemas["Group"]; me?: string; error?: unknown; reload: () => Promise<void> }
const FrameContext = createContext<Frame | undefined>(undefined);
export const useGroupFrame = () => useContext(FrameContext);

/** Around every page of a group: its colour, and what the half oval shows. */
export function GroupFrame({ children }: { children: ReactNode }) {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, error, reload } = useData(groupId, async () => {
    const [{ group }, { account }] = await Promise.all([unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })), unwrap(api.GET("/v1/me"))]);
    if (group) rememberGroups([group]);
    // Only an unusual state needs the number. The page works without it.
    const isSmall = group?.status === "GROUP_STATUS_PENDING" || group?.status === "GROUP_STATUS_RESTRICTED";
    const rules = isSmall ? await unwrap(api.GET("/v1/groups/{groupId}/rules", { params: { path: { groupId } } })).catch(() => undefined) : undefined;
    return { group, me: account?.accountId, minimum: rules?.rules?.groupMinimumSize };
  }, 20_000);
  useData("unread", () => loadUnread(api), 20_000);
  const group = data?.group ?? knownGroup(groupId);
  const me = data?.me;
  const minimum = data?.minimum;
  const frame = useMemo(() => ({ groupId, group, me, minimum, error, reload }), [groupId, group, me, minimum, error, reload]);
  return <GroupColourContext.Provider value={colourOf(group ?? { groupId })}><FrameContext.Provider value={frame}>{children}</FrameContext.Provider></GroupColourContext.Provider>;
}

/** Room for the labels that hang below the half oval. */
const BELOW = 72;
/** How much of a page the half oval takes, for scrolling to something below it. */
export const useHeaderSize = () => useOval("group", 0).height + BELOW;

/** The name decodes itself when somebody comes to a group, and not again on each of its pages. */
let lastGroup: string | undefined;

/** The half oval of a group, at the top of each of its sections. */
export function GroupHeader({ current }: { current: Section }) {
  const router = useRouter();
  const frame = useGroupFrame()!;
  const { groupId, group, me } = frame;
  const colour = groupColour(colourOf(group ?? { groupId }), useIsDark());
  const { ink, surface } = usePlainColours();
  const [isArriving] = useState(() => lastGroup !== groupId);
  useEffect(() => { lastGroup = groupId; }, [groupId]);
  const name = group?.name ?? " ";
  const decoded = useDecoded(isArriving ? name : " ");
  const { points, ...oval } = useOval("group", SECTIONS.length + 1);
  const middle = SECTIONS.length / 2;
  const go = (name: Section) => { if (name !== current) router.replace({ pathname: `/groups/[groupId]/${name}`, params: { groupId } }); };
  const unread = useUnread().get(groupId) ?? 0;
  const canManage = group !== undefined && group.ownerAccountId === me && !["GROUP_STATUS_SUSPENDED", "GROUP_STATUS_CLOSED"].includes(group.status);
  return (
    <View style={{ paddingBottom: BELOW }}>
      <StatusBar style={colour.onMain === neutral.surface ? "light" : "dark"} />
      <Oval {...oval} fill={colour.main} line={colour.deep}>
        <View style={[styles.middle, { top: 46 + oval.above }]}>
          <NativeText accessibilityRole="header" accessibilityLabel={name} numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.name, { color: colour.onMain }]}>{isArriving ? decoded : name}</NativeText>
          <NativeText maxFontSizeMultiplier={1.2} style={[styles.count, { color: colour.onMain }]}>{group ? countMembers(group.memberCount) : " "}</NativeText>
          {canManage && (
            <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/groups/[groupId]/settings", params: { groupId } })} style={({ pressed }) => [styles.invite, { backgroundColor: surface }, pressed && { opacity: 0.8 }]}>
              <Icon name="settings" size={17} color={ink} /><NativeText maxFontSizeMultiplier={1.2} style={[styles.inviteText, { color: ink }]}>Group settings</NativeText>
            </Pressable>
          )}
        </View>
        {SECTIONS.map(({ name, label, icon, ...rest }, i) => {
          const isCurrent = name === current;
          const count = name === "chat" && !isCurrent ? unread : 0;
          return (
            <View key={name} style={[at(points[i < middle ? i : i + 1]!, 50), { zIndex: i < middle ? SECTIONS.length - i : i }]}>
              <Pop key={String(isCurrent)} delay={isArriving ? i * 45 : 0}>
                <RoundButton
                  label={isCurrent ? `${label}, open now` : `${label}${spokenNew(count)}`} size={50} onPress={() => go(name)}
                  style={{ borderWidth: 3, borderColor: isCurrent ? ink : colour.deep, backgroundColor: isCurrent ? ink : surface }}
                >
                  <Icon name={icon} color={isCurrent ? surface : colour.deep} />
                </RoundButton>
                <UnreadBadge count={count} />
              </Pop>
              <OvalLabel isCurrent={isCurrent} shift={"shift" in rest ? rest.shift : 0}>{label}</OvalLabel>
            </View>
          );
        })}
        <View style={at(points[middle]!, 88)}>
          <RoundButton label={current === "members" ? "Members, open now" : `${group?.name ?? "Group"}, see the members`} size={88} onPress={() => go("members")} style={{ borderWidth: 5, borderColor: surface, backgroundColor: colour.deep }}>
            <NativeText allowFontScaling={false} style={[styles.initials, { color: surface }]}>{initialsOf(group?.name ?? "")}</NativeText>
            <GroupPicture groupId={groupId} photoId={group?.picturePhotoId} isRound />
          </RoundButton>
          <OvalLabel isCurrent={current === "members"}>Members</OvalLabel>
        </View>
      </Oval>
    </View>
  );
}

/** In place of the half oval while somebody types, so that the messages stay in view above the keyboard. */
export function GroupBar() {
  const { groupId, group } = useGroupFrame()!;
  const { top } = useSafeAreaInsets();
  const colour = groupColour(colourOf(group ?? { groupId }), useIsDark());
  return (
    <View style={{ paddingTop: top + 8, paddingBottom: 8, paddingHorizontal: EDGE, backgroundColor: colour.main }}>
      <StatusBar style={colour.onMain === neutral.surface ? "light" : "dark"} />
      <NativeText accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.name, { fontSize: 20, lineHeight: 26, color: colour.onMain }]}>{group?.name ?? " "}</NativeText>
    </View>
  );
}

/** Why something in this group cannot be used. Nothing while the group is active. */
export function GroupStatus() {
  const { group, minimum } = useGroupFrame() ?? {};
  const colours = useColours();
  if (!group || group.status === "GROUP_STATUS_ACTIVE") return null;
  const { label, explanation } = describeGroupStatus(group.status);
  const missing = ["GROUP_STATUS_PENDING", "GROUP_STATUS_RESTRICTED"].includes(group.status) ? describeMissing(group.memberCount, minimum) : undefined;
  return (
    <View style={{ borderRadius: radius.card, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.surface, paddingHorizontal: EDGE, paddingVertical: 12 }}>
      <NativeText style={[styles.inviteText, { fontSize: 15, lineHeight: 22, color: colours.ink }]}>{label}</NativeText>
      <NativeText style={{ fontFamily: font, fontSize: 14, lineHeight: 20, color: colours.muted }}>{[explanation, missing].filter(Boolean).join(" ")}</NativeText>
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { position: "absolute", left: "17%", right: "17%", alignItems: "center" },
  name: { fontFamily: display, fontSize: 25, lineHeight: 31, fontWeight: "800", textAlign: "center" },
  count: { fontFamily: font, fontSize: 13, lineHeight: 18, fontWeight: "500" },
  invite: { marginTop: 4, minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 7 },
  inviteText: { fontFamily: font, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  initials: { fontFamily: display, fontSize: 33, lineHeight: 42, fontWeight: "800" },
});
