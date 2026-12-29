import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Animated, Pressable, type ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import type { Schemas } from "@/lib/api/client";
import { GroupPicture } from "@/groups/group-picture";
import { EDGE, useColours } from "@/ui/theme";
import { describePhoto } from "./load";

const SIZE = 92;
const STEP = 76;

/** The album below a photo, like cards in a circle: the one in the middle is in front, the others turn away. Stopping at one opens it. */
export function FilmStrip({ photos, names, current, onChoose }: { photos: Schemas["Photo"][]; names: Record<string, string>; current: string; onChoose: (photoId: string) => void }) {
  const colours = useColours();
  const width = useWindowDimensions().width - 2 * EDGE;
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const [x] = useState(() => new Animated.Value(0));
  const at = photos.findIndex((one) => one.photoId === current);
  useEffect(() => { if (at >= 0) list.current?.scrollTo({ x: at * STEP, animated: true }); }, [at]);
  return (
    <Animated.ScrollView
      ref={list} horizontal showsHorizontalScrollIndicator={false} snapToInterval={STEP} decelerationRate="fast" scrollEventThrottle={16} accessibilityLabel="Other photos"
      contentOffset={{ x: Math.max(at, 0) * STEP, y: 0 }} contentContainerStyle={{ paddingHorizontal: (width - STEP) / 2, paddingVertical: 10 }}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
      onMomentumScrollEnd={({ nativeEvent }) => { const next = photos[Math.round(nativeEvent.contentOffset.x / STEP)]; if (next && next.photoId !== current) onChoose(next.photoId); }}
    >
      {photos.map((photo, i) => {
        const range = [-2, -1, 0, 1, 2].map((by) => (i + by) * STEP);
        const follow = <Value extends number | string>(outputRange: Value[]) => x.interpolate<Value>({ inputRange: range, outputRange, extrapolate: "clamp" });
        return (
          <Animated.View key={photo.photoId} style={{ width: STEP, height: SIZE, alignItems: "center", zIndex: photos.length - Math.abs(i - at), opacity: follow([0.45, 0.75, 1, 0.75, 0.45]), transform: [{ perspective: 600 }, { scale: follow([0.66, 0.8, 1, 0.8, 0.66]) }, { rotateY: follow(["-38deg", "-24deg", "0deg", "24deg", "38deg"]) }] }}>
            <Pressable
              accessibilityRole="button" accessibilityLabel={`Open: ${describePhoto(photo, names[photo.uploaderAccountId] ?? "")}`} accessibilityState={{ selected: photo.photoId === current }} onPress={() => onChoose(photo.photoId)}
              style={[styles.picture, { borderColor: photo.photoId === current ? colours.accent : colours.surface, backgroundColor: colours.tint }]}
            >
              <View style={StyleSheet.absoluteFill}>{photo.thumbnailReady && <GroupPicture groupId={photo.groupId} photoId={photo.photoId} />}</View>
            </Pressable>
          </Animated.View>
        );
      })}
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({ picture: { width: SIZE, height: SIZE, borderRadius: 16, borderWidth: 3, overflow: "hidden" } });
