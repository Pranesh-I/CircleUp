import { Image } from "expo-image";
import { StyleSheet } from "react-native";
import { storageOrigin } from "@/photos/config";
import { useSignedImage } from "@/photos/use-signed-image";

/** Covers the initials or the rings behind it. While it loads, and when the photo no longer exists, those stay in view. */
export function GroupPicture({ groupId, photoId, isRound = false }: { groupId: string; photoId?: string; isRound?: boolean }) {
  return photoId && storageOrigin ? <Picture key={photoId} groupId={groupId} photoId={photoId} isRound={isRound} /> : null;
}

function Picture({ groupId, photoId, isRound }: { groupId: string; photoId: string; isRound: boolean }) {
  const { source, hasFailed, onLoad, onError } = useSignedImage(groupId, photoId, "PHOTO_VARIANT_THUMBNAIL");
  if (!source || hasFailed) return null;
  return <Image source={source} cachePolicy="memory" contentFit="cover" accessible={false} onLoad={onLoad} onError={onError} style={[StyleSheet.absoluteFill, isRound && { borderRadius: 100 }]} />;
}
