import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { api } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import { currentPosition } from "@/location";
import { formatPlace, type Position } from "@/location/places";
import { Field } from "@/ui/forms";
import { Button, ErrorNote, Page, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";

const UNCLEAR = "We do not know whether the pin was saved. Go back and check the list before you try again.";

/** The middle of the map comes along in the address of this page, if there is a map. */
export default function NewPin() {
  const { groupId, latitude, longitude } = useLocalSearchParams<{ groupId: string; latitude?: string; longitude?: string }>();
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [middle] = useState<Position | undefined>(() => latitude && longitude ? { latitude: Number(latitude), longitude: Number(longitude), accuracyMeters: 0, captureTime: new Date().toISOString() } : undefined);
  const add = useAction(async ({ text, isMiddle }: { text: string; isMiddle: boolean }, key) => {
    const position = isMiddle ? middle : await currentPosition();
    return unwrap(api.POST("/v1/groups/{groupId}/location/pins", { params: { path: { groupId }, header: withKey(key) }, body: { label: text, position } }));
  });
  const pin = (isMiddle: boolean) => void add.run({ text: label.trim(), isMiddle }, () => router.back());
  return (
    <Page>
      <Text>Everybody in the group sees it, with your name, for 24 hours.</Text>
      <Field label="Label (optional)" value={label} onChangeText={setLabel} maxLength={100} />
      <ErrorNote error={add.error} messages={{ NETWORK: UNCLEAR, UNAVAILABLE: UNCLEAR, DEADLINE_EXCEEDED: UNCLEAR, RESOURCE_EXHAUSTED: "You have 20 pins, which is the most. Delete one first." }} />
      <Button label="Pin where I am" busyLabel="Adding" isBusy={add.isPending} onPress={() => pin(false)} />
      {middle && <Button kind="ordinary" label={`Pin the middle of the map (${formatPlace(middle)})`} isDisabled={add.isPending} onPress={() => pin(true)} />}
    </Page>
  );
}
