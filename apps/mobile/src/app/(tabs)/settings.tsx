import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RingingCard } from "@/calls/ringing-card";
import { type CallPosition, changeSettings, useSettings } from "@/settings";
import { Button, Card, Page, Row, Switch, Text } from "@/ui/parts";
import { usePlainColours } from "@/ui/theme";
import { Wallpaper, wallpapers } from "@/ui/wallpaper";
import { changeLook } from "@/ui/wipe";

const POSITIONS: { name: CallPosition; label: string }[] = [
  { name: "left", label: "Top left" }, { name: "centre", label: "Top centre" }, { name: "right", label: "Top right" }, { name: "huge", label: "Middle, huge" },
];

export default function SettingsPage() {
  const { wallpaper, callPosition, isDark } = useSettings();
  const router = useRouter();
  const [isTrying, setTrying] = useState(false);
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
      <Page>
        <Text kind="title">Settings</Text>
        <Card>
          <View><Text kind="heading">Look</Text><Text kind="extra">Only on this phone.</Text></View>
          <Switch label="Dark mode" isOn={isDark} onChange={(isOn, { nativeEvent }) => changeLook(isOn, { x: nativeEvent.pageX, y: nativeEvent.pageY })} />
        </Card>
        <Card>
          <View><Text kind="heading">Home wallpaper</Text><Text kind="extra">Shown behind your groups on the home page. Only on this phone.</Text></View>
          <View accessibilityRole="radiogroup" style={styles.grid}>
            {wallpapers.map(({ name, label }) => (
              <Choice key={name} label={label} isChosen={name === wallpaper} onPress={() => changeSettings({ wallpaper: name })}><Wallpaper name={name} /></Choice>
            ))}
          </View>
        </Card>
        <Card>
          <View><Text kind="heading">Incoming calls</Text><Text kind="extra">Where a call appears while you use CircleUp, in every group.</Text></View>
          <View accessibilityRole="radiogroup" style={styles.grid}>
            {POSITIONS.map(({ name, label }) => (
              <Choice key={name} label={label} isChosen={name === callPosition} onPress={() => changeSettings({ callPosition: name })}>
                <View style={[StyleSheet.absoluteFill, { backgroundColor: "#ffb784" }]}><View style={styles.ground} /><View style={[styles.call, small[name]]} /></View>
              </Choice>
            ))}
          </View>
          <Button kind="ordinary" label="Try it" onPress={() => setTrying(true)} />
        </Card>
        <Card>
          <Row title="Notifications" extra="What your phones tell you" onPress={() => router.push("/account/notifications")} />
          <Row title="Blocked people" extra="See whom you blocked, and unblock them" onPress={() => router.push("/account/blocked")} />
        </Card>
      </Page>
      {isTrying && <View style={StyleSheet.absoluteFill}><RingingCard title="An example" text="This is how a call looks" position={callPosition} onDecline={() => setTrying(false)} onAccept={() => setTrying(false)} /></View>}
    </SafeAreaView>
  );
}

function Choice({ label, isChosen, onPress, children }: { label: string; isChosen: boolean; onPress: () => void; children: React.ReactNode }) {
  const colours = usePlainColours();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: isChosen }} accessibilityLabel={label} onPress={onPress} style={[styles.choice, isChosen ? { borderWidth: 4, borderColor: colours.ink } : { margin: 3, borderColor: colours.line }]}>
      {children}
      <View style={[styles.name, { borderColor: colours.line, backgroundColor: colours.surface }]}><Text kind="label" style={{ fontSize: 13, lineHeight: 18 }}>{isChosen ? `✓ ${label}` : label}</Text></View>
    </Pressable>
  );
}

const small = { left: { left: 8 }, centre: { left: "30%" }, right: { right: 8 }, huge: { left: "15%", width: "70%", top: 22, height: 48 } } as const;
const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { flexBasis: "40%", flexGrow: 1, height: 120, borderRadius: 16, borderWidth: 1, overflow: "hidden", justifyContent: "flex-end" },
  name: { alignSelf: "flex-start", margin: 8, borderRadius: 9, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 2 },
  ground: { position: "absolute", left: 0, right: 0, bottom: 0, height: 40, backgroundColor: "#7a3f8e" },
  call: { position: "absolute", top: 8, width: "40%", height: 26, borderRadius: 7, borderWidth: 2, borderColor: "#ffffff", backgroundColor: "#2f4bff" },
});
