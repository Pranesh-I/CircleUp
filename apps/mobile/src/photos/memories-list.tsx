import { useRouter } from "expo-router";
import { View } from "react-native";
import { api } from "@/auth";
import { phoneZone } from "@/events/time";
import { unwrap } from "@/lib/api/client";
import { loadNames, UNKNOWN } from "@/lib/people";
import { Card, Text } from "@/ui/parts";
import { useData } from "@/ui/use-data";
import { loadCandidates, remember } from "./memories";
import { Thumbnail } from "./thumbnail";

const MOST_PHOTOS = 4;

/** What the group did on this day. An extra: the album says nothing if it cannot be loaded. */
export function Memories({ groupId }: { groupId: string }) {
  const router = useRouter();
  const { data } = useData(`memories ${groupId}`, async () => {
    const now = Date.now();
    const { group } = await unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } }));
    const memories = remember(await loadCandidates(api, groupId, group?.createTime, now), now, phoneZone());
    return { memories, names: await loadNames(api, memories.flatMap((one) => one.photos.slice(0, MOST_PHOTOS)).map((photo) => photo.uploaderAccountId)) };
  });
  return data?.memories.map(({ label, title, photos }) => (
    <Card key={label}>
      <Text kind="heading">{`${title ? `${label}: ${title}` : label} 📸`}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {photos.slice(0, MOST_PHOTOS).map((photo, place) => (
          <Thumbnail
            key={photo.photoId} photo={photo} place={place} uploader={data.names[photo.uploaderAccountId] || UNKNOWN}
            onOpen={() => router.push({ pathname: "/groups/[groupId]/photos/[photoId]", params: { groupId, photoId: photo.photoId } })}
          />
        ))}
      </View>
      {photos.length > MOST_PHOTOS && <Text kind="extra">{`${photos.length} photos from that day are in the album.`}</Text>}
    </Card>
  ));
}
