import { StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { drawings } from "./drawings";
import { useIsDark, usePlainColours } from "./theme";

export type WallpaperName = keyof typeof drawings | "none";
export const wallpapers: { name: WallpaperName; label: string }[] = [
  { name: "campfire", label: "Campfire" }, { name: "circles", label: "Circles" }, { name: "city", label: "City night" }, { name: "none", label: "No wallpaper" },
];

/** Fills the room it is in. Decoration only: whatever stands on it needs a background of its own. `height` keeps the drawing at the bottom of a high page. */
export function Wallpaper({ name, height }: { name: WallpaperName; height?: number }) {
  const picture = name === "none" ? undefined : drawings[name];
  const isDark = useIsDark();
  const { page } = usePlainColours();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: "hidden", justifyContent: "flex-end", backgroundColor: picture?.sky ?? page }]}>
      {picture && <View style={{ height: height ?? "100%" }}><SvgXml xml={picture.svg} width="100%" height="100%" /></View>}
      {picture && isDark && <View style={[StyleSheet.absoluteFill, { backgroundColor: "#11101773" }]} />}
    </View>
  );
}
