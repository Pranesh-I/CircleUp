import { Redirect, useLocalSearchParams } from "expo-router";

/** A group opens on its photos. Chat takes this place when it exists. */
export default function Group() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  return <Redirect href={{ pathname: "/groups/[groupId]/photos", params: { groupId } }} />;
}
