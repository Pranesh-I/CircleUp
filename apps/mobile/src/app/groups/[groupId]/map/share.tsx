import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { api } from "@/auth";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { countMembers } from "@/lib/format";
import { currentPosition, loadSharing, sharing } from "@/location";
import { formatClock } from "@/location/places";
import { Button, ErrorNote, Loading, Page, Switch, Text } from "@/ui/parts";
import { radius, useColours } from "@/ui/theme";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

type Duration = NonNullable<Schemas["StartSharingBody"]["duration"]>;
const DURATIONS: [Duration, string, number][] = [["SHARING_DURATION_FIFTEEN_MINUTES", "15 minutes", 15], ["SHARING_DURATION_ONE_HOUR", "1 hour", 60], ["SHARING_DURATION_FOUR_HOURS", "4 hours", 240]];

/** M10: says who sees it and until when, before Android asks for the permission. */
export default function Share() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const colours = useColours();
  const [duration, setDuration] = useState(DURATIONS[0]!);
  const [hasConsent, setConsent] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  const { data: group, error } = useData(groupId, async () => (await unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }))).group);
  const start = useAction(async (chosen: Duration, key) => {
    const position = await currentPosition(); // Without it, there is nothing to share.
    try {
      const { session } = await unwrap(api.POST("/v1/groups/{groupId}/location/sessions", { params: { path: { groupId }, header: withKey(key) }, body: { duration: chosen, consent: true } }));
      return { session, position };
    } catch (failure) {
      if (failure instanceof ApiError && failure.isAmbiguous) void loadSharing().catch(() => undefined); // It may have started. Then the bar shows it.
      throw failure;
    }
  });
  if (!group) return <Page><ErrorNote error={error} />{!error && <Loading />}</Page>;
  return (
    <Page>
      <Text kind="heading">For how long?</Text>
      <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
        {DURATIONS.map((one) => {
          const isChosen = one[0] === duration[0];
          return (
            <Pressable
              key={one[0]} accessibilityRole="radio" accessibilityState={{ checked: isChosen }} onPress={() => setDuration(one)}
              style={{ minHeight: 52, borderRadius: radius.control, borderWidth: isChosen ? 3 : 1, borderColor: isChosen ? colours.accent : colours.field, backgroundColor: isChosen ? colours.tint : colours.surface, justifyContent: "center", paddingHorizontal: 16 }}
            >
              <Text kind="label">{isChosen ? "✓ " : ""}{one[1]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text>Everybody in {group.name} ({countMembers(group.memberCount)}) sees where you are until {formatClock(now + duration[2] * 60_000)}. People who join in the meantime see it too.</Text>
      <Text kind="extra">It also goes on while you use other apps or the screen is off. A notification shows that. If you close CircleUp completely, your last position stays visible until the time is up or you stop.</Text>
      <Switch label={`Show my location to everybody in ${group.name}`} isOn={hasConsent} onChange={setConsent} />
      <ErrorNote error={start.error} />
      {(start.error as ApiError | undefined)?.reason === "DEVICE_DENIED" && <Button kind="ordinary" label="Open the phone's settings" onPress={() => void Linking.openSettings()} />}
      <Button
        label="Start sharing" busyLabel="Finding your location" isBusy={start.isPending} isDisabled={!hasConsent}
        onPress={() => void start.run(duration[0], ({ session, position }) => {
          if (session) void sharing.begin({ sessionId: session.sessionId, groupId, groupName: group.name, expireTime: session.expireTime ?? "" }, position);
          router.back();
        })}
      />
    </Page>
  );
}
