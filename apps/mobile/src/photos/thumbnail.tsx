import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import type { Schemas } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { Bone, Rise } from "@/ui/motion";
import { Button, Text } from "@/ui/parts";
import { useColours } from "@/ui/theme";
import { describePhoto } from "./load";
import { useSignedImage } from "./use-signed-image";

/** A small picture with who added it and when. */
export function Thumbnail({ photo, place, uploader, isChosen, isDisabled = false, onOpen }: { photo: Schemas["Photo"]; /** Counted from the newest: the first ones arrive one after the other. */ place: number; uploader: string; /** While photos are chosen, this one is or is not. */ isChosen?: boolean; isDisabled?: boolean; onOpen: () => void }) {
  const colours = useColours();
  return (
    <Rise delay={Math.min(place, 7) * 45} style={styles.cell}>
      <Pressable accessibilityRole={isChosen === undefined ? "button" : "checkbox"} accessibilityState={{ checked: isChosen, disabled: isDisabled }} disabled={isDisabled}
        accessibilityLabel={isChosen === undefined ? `Open: ${describePhoto(photo, uploader)}` : describePhoto(photo, uploader)} onPress={onOpen}
        style={[styles.picture, isDisabled && { opacity: 0.4 }, { borderWidth: isChosen ? 4 : 1, borderColor: isChosen ? colours.accent : colours.line, backgroundColor: colours.tint }]}>
        {photo.thumbnailReady ? <Preview photo={photo} /> : <Text kind="extra" style={styles.words}>Preview is being prepared</Text>}
        {isChosen && <View style={[styles.tick, { backgroundColor: colours.fill }]}><Icon name="check" size={20} color={colours.onFill} /></View>}
      </Pressable>
      {photo.caption ? <Text kind="label" numberOfLines={2}>{photo.caption}</Text> : null}
      <Text kind="extra">{`${uploader}, ${formatTime(photo.createTime)}`}</Text>
    </Rise>
  );
}

function Preview({ photo }: { photo: Schemas["Photo"] }) {
  const { source, hasFailed, onLoad, onError, retry } = useSignedImage(photo.groupId, photo.photoId, "PHOTO_VARIANT_THUMBNAIL");
  if (hasFailed) return <View style={styles.words}><Text kind="extra">Preview not available</Text><Button kind="ordinary" label="Try again" onPress={retry} /></View>;
  if (!source) return <Bone style={[StyleSheet.absoluteFill, { height: "100%", borderRadius: 0 }]} />;
  return <Image source={source} cachePolicy="memory" contentFit="cover" accessible={false} onLoad={onLoad} onError={onError} style={StyleSheet.absoluteFill} />;
}

const styles = StyleSheet.create({
  cell: { width: "47%", flexGrow: 1, gap: 4 },
  picture: { aspectRatio: 1, borderRadius: 14, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  tick: { position: "absolute", right: 8, top: 8, width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  words: { padding: 8, gap: 8, textAlign: "center" },
});
