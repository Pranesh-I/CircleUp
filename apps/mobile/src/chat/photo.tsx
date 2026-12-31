import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ApiError } from "@/lib/api/errors";
import { useSignedImage } from "@/photos/use-signed-image";
import { Bone } from "@/ui/motion";
import { Button, Text } from "@/ui/parts";
import { useColours } from "@/ui/theme";

const AGAIN_MS = 2_000;
const TRIES = 15;

/** A photo of the album in the conversation. Media decides who may see it. Holding it opens the menu of the message. */
export function ChatPhoto({ groupId, photoId, label, onHold }: { groupId: string; photoId: string; label: string; onHold?: () => void }) {
  const colours = useColours();
  const router = useRouter();
  const { source, error, hasFailed, onLoad, onError, retry } = useSignedImage(groupId, photoId, "PHOTO_VARIANT_THUMBNAIL");
  const [tries, setTries] = useState(0);
  const reason = error instanceof ApiError ? error.reason : undefined;
  // The small picture is made after the upload. Look a few times, then the person decides.
  const isEarly = hasFailed && reason === "FAILED_PRECONDITION" && tries < TRIES;
  useEffect(() => {
    if (!isEarly) return;
    const timer = setTimeout(() => { setTries((n) => n + 1); retry(); }, AGAIN_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `retry` is new each time.
  }, [isEarly]);
  if (hasFailed && !isEarly) {
    return (
      <View style={[styles.photo, styles.gone, { backgroundColor: colours.tint }]}>
        <Text kind="extra" style={{ textAlign: "center" }}>{reason === "NOT_FOUND" ? "This photo is no longer available" : "The photo could not be loaded"}</Text>
        {reason !== "NOT_FOUND" && <Button kind="ordinary" label="Try again" onPress={retry} />}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="imagebutton" accessibilityLabel={`Open the photo: ${label}`} onLongPress={onHold} delayLongPress={280}
      onPress={() => router.push({ pathname: "/groups/[groupId]/photos/[photoId]", params: { groupId, photoId } })} style={[styles.photo, { backgroundColor: colours.tint }]}
    >
      {source ? <Image source={source} cachePolicy="memory" contentFit="cover" accessible={false} onLoad={onLoad} onError={onError} style={StyleSheet.absoluteFill} />
        : <Bone style={[StyleSheet.absoluteFill, { height: "100%", borderRadius: 0 }]} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  photo: { width: 232, maxWidth: "100%", aspectRatio: 4 / 3, borderRadius: 11, overflow: "hidden", marginBottom: 4 },
  gone: { alignItems: "center", justifyContent: "center", gap: 8, padding: 10 },
});
