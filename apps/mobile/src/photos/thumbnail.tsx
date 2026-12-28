import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import type { Schemas } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { Bone, Rise } from "@/ui/motion";
import { Button, Text } from "@/ui/parts";
import { useColours } from "@/ui/theme";
import { describePhoto } from "./load";
import { useSignedImage } from "./use-signed-image";

/** A small picture with who added it and when. */
export function Thumbnail({ photo, place, uploader, onOpen }: { photo: Schemas["Photo"]; /** Counted from the newest: the first ones arrive one after the other. */ place: number; uploader: string; onOpen: () => void }) {
  const colours = useColours();
  return (
    <Rise delay={Math.min(place, 7) * 45} style={styles.cell}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open: ${describePhoto(photo, uploader)}`} onPress={onOpen} style={[styles.picture, { borderColor: colours.line, backgroundColor: colours.tint }]}>
        {photo.thumbnailReady ? <Preview photo={photo} /> : <Text kind="extra" style={styles.words}>Preview is being prepared</Text>}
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
  picture: { aspectRatio: 1, borderWidth: 1, borderRadius: 14, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  words: { padding: 8, gap: 8, textAlign: "center" },
});
